-- Organisation accounts, step 7: an organisation asks for a single place, a
-- LocaStar admin decides. Plus two fixes found while building it.
--
-- 1. A new place could be created already verified, boosted, owned and rated.
--    The insert policy checked who was inserting and nothing about what, and
--    `authenticated` holds INSERT on every column, so one request could create
--    a place showing "Verified", sitting in boosted slots and reading
--    "★ 5.0 (999)". Proven with a rollback probe on 2026-12-18 and, checked the
--    same day, never used: no place is boosted, owned without an approved
--    claim, verified without an owner, or carries a review count that does not
--    match its reviews. The UPDATE side was already guarded by
--    restrict_creator_location_update; nothing guarded INSERT.
--
--    The trigger name starts with "a_" on purpose. BEFORE triggers fire in
--    name order and clamp_activity_expiry reads is_boosted, so the reset has to
--    happen before it or a forged boost would still win the long expiry.
--
-- 2. Staff who had added a place themselves were missing from the edit log.
--    log_location_edited skips a place's creator (their own edits to their own
--    place are not moderation), but once an organisation manages the place the
--    creator editing it is staff at work, and the organisation's admin is
--    owed the record (0183's activity list reads it).
--
-- 3. Requests. Only the organisation's admin (the shared mailbox) asks, since
--    taking over a place is the organisation's decision, not one staff member's.
--    Requests are read and written only through the functions below; the table
--    grants nothing to anon or authenticated. An approval refuses a place
--    another organisation already manages: two organisations wanting one
--    place is for the owner to research by hand (2026-12-18), so the admin has
--    to release it from the other organisation first, deliberately.

create or replace function public.sanitize_location_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Imports and the SQL editor run with no user, and admins may set anything.
  if auth.uid() is null or is_admin() then
    return new;
  end if;
  new.is_boosted := false;
  new.is_claimed := false;
  new.claimed_by := null;
  new.avg_rating := 0;
  new.review_count := 0;
  new.created_at := now();
  new.removed_at := null;
  new.google_place_id := null;
  new.import_batch := null;
  if new.organisation_id is not null and new.visibility <> 'public' then
    raise exception 'Only public places can belong to an organisation';
  end if;
  -- The insert policy has already checked the organisation is the caller's to
  -- manage, and a place an organisation manages is verified by definition.
  new.is_verified := new.organisation_id is not null;
  return new;
end;
$$;

create trigger a_locations_sanitize_insert
  before insert on public.locations
  for each row execute function public.sanitize_location_insert();

create or replace function public.log_location_edited()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ignored constant text[] := array[
    'id', 'geom', 'search_text', 'avg_rating', 'review_count', 'status', 'removed_at', 'kommun_code'
  ];
  before_row jsonb := to_jsonb(old);
  after_row jsonb := to_jsonb(new);
  changes jsonb := '{}'::jsonb;
  col text;
begin
  if coalesce(current_setting('locastar.rating_refresh', true), 'off') = 'on'
     or coalesce(current_setting('locastar.account_delete', true), 'off') = 'on'
     or auth.uid() is null
     or (auth.uid() = old.created_by
         and not (old.organisation_id is not null and org_may_manage(old.organisation_id)))
     or (old.visibility = 'private' and is_event_cohost(old.id)) then
    return new;
  end if;

  for col in select key from jsonb_each(after_row) loop
    if not (col = any (ignored)) and before_row -> col is distinct from after_row -> col then
      changes := changes || jsonb_build_object(
        col, jsonb_build_object('from', before_row -> col, 'to', after_row -> col)
      );
    end if;
  end loop;

  if changes = '{}'::jsonb then
    return new;
  end if;

  perform log_moderation_action(
    'location_edited', 'location', new.id,
    jsonb_build_object('name', new.name, 'changes', changes)
  );
  return new;
end;
$$;

create table public.organisation_place_requests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null,
  note text check (note is null or char_length(note) <= 1000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 1000),
  created_at timestamptz not null default now()
);

create unique index organisation_place_requests_one_pending
  on public.organisation_place_requests (organisation_id, location_id)
  where status = 'pending';
create index organisation_place_requests_waiting
  on public.organisation_place_requests (created_at)
  where status = 'pending';
create index organisation_place_requests_location
  on public.organisation_place_requests (location_id);
create index organisation_place_requests_org
  on public.organisation_place_requests (organisation_id, created_at desc);

alter table public.organisation_place_requests enable row level security;
revoke all on public.organisation_place_requests from anon, authenticated;
grant select, insert, update on public.organisation_place_requests to service_role;

create or replace function public.org_request_places(p_org uuid, p_location_ids uuid[], p_note text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not is_org_admin(p_org) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if (select plan from organisations where id = p_org) = 'ended' then
    raise exception 'This organisation''s plan has ended';
  end if;
  if coalesce(array_length(p_location_ids, 1), 0) > 100 then
    raise exception 'At most 100 places per request';
  end if;
  insert into organisation_place_requests (organisation_id, location_id, requested_by, note)
  select p_org, l.id, auth.uid(), nullif(btrim(left(coalesce(p_note, ''), 1000)), '')
    from locations l
   where l.id = any (p_location_ids)
     and l.visibility = 'public'
     and l.status = 'active'
     and l.organisation_id is distinct from p_org
  on conflict (organisation_id, location_id) where status = 'pending' do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.org_withdraw_place_request(p_request uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update organisation_place_requests
     set status = 'withdrawn', decided_by = auth.uid(), decided_at = now()
   where id = p_request
     and status = 'pending'
     and is_org_admin(organisation_id);
  return found;
end;
$$;

create or replace function public.org_place_requests(p_org uuid, p_limit integer default 50)
returns table (
  id uuid,
  location_id uuid,
  location_name text,
  city text,
  status text,
  note text,
  decision_note text,
  created_at timestamptz,
  decided_at timestamptz,
  requested_by_username text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_admin() or is_org_admin(p_org)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select r.id, l.id, l.name, l.city, r.status, r.note, r.decision_note,
           r.created_at, r.decided_at, p.username
      from organisation_place_requests r
      join locations l on l.id = r.location_id
      left join profiles p on p.id = r.requested_by
     where r.organisation_id = p_org
     order by (r.status = 'pending') desc, r.created_at desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create or replace function public.admin_list_place_requests(p_pending_only boolean default true, p_limit integer default 100)
returns table (
  id uuid,
  organisation_id uuid,
  organisation_name text,
  organisation_kommun text,
  location_id uuid,
  location_name text,
  city text,
  location_kommun text,
  requested_by_username text,
  note text,
  status text,
  created_at timestamptz,
  decided_at timestamptz,
  decision_note text,
  current_organisation_name text,
  verified_owner_username text,
  creator_username text,
  other_pending integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select r.id, o.id, o.name, ok.name,
           l.id, l.name, l.city, lk.name,
           rp.username, r.note, r.status, r.created_at, r.decided_at, r.decision_note,
           co.name,
           case when l.is_verified and l.claimed_by is not null then op.username end,
           cp.username,
           (select count(*)::integer from organisation_place_requests x
             where x.location_id = r.location_id and x.status = 'pending' and x.id <> r.id)
      from organisation_place_requests r
      join organisations o on o.id = r.organisation_id
      join locations l on l.id = r.location_id
      left join kommuner ok on ok.code = o.kommun_code
      left join kommuner lk on lk.code = l.kommun_code
      left join organisations co on co.id = l.organisation_id and co.id <> r.organisation_id
      left join profiles rp on rp.id = r.requested_by
      left join profiles op on op.id = l.claimed_by
      left join profiles cp on cp.id = l.created_by
     where (not coalesce(p_pending_only, true) or r.status = 'pending')
     order by r.created_at desc
     limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create or replace function public.admin_decide_place_request(p_request uuid, p_approve boolean, p_note text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r organisation_place_requests;
  v_current uuid;
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into r from organisation_place_requests where id = p_request for update;
  if not found then
    raise exception 'No such request';
  end if;
  if r.status <> 'pending' then
    raise exception 'This request has already been decided';
  end if;

  if p_approve then
    select organisation_id into v_current
      from locations
     where id = r.location_id and visibility = 'public' and status = 'active';
    if not found then
      raise exception 'The place is no longer public';
    end if;
    if v_current is not null and v_current <> r.organisation_id then
      raise exception 'Another organisation manages this place. Release it there first.';
    end if;
    update locations
       set organisation_id = r.organisation_id, is_verified = true
     where id = r.location_id;
  end if;

  update organisation_place_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(),
         decided_at = now(),
         decision_note = nullif(btrim(left(coalesce(p_note, ''), 1000)), '')
   where id = r.id;

  return case when p_approve then 'approved' else 'declined' end;
end;
$$;

revoke execute on function public.org_request_places(uuid, uuid[], text) from public, anon;
revoke execute on function public.org_withdraw_place_request(uuid) from public, anon;
revoke execute on function public.org_place_requests(uuid, integer) from public, anon;
revoke execute on function public.admin_list_place_requests(boolean, integer) from public, anon;
revoke execute on function public.admin_decide_place_request(uuid, boolean, text) from public, anon;
grant execute on function public.org_request_places(uuid, uuid[], text) to authenticated;
grant execute on function public.org_withdraw_place_request(uuid) to authenticated;
grant execute on function public.org_place_requests(uuid, integer) to authenticated;
grant execute on function public.admin_list_place_requests(boolean, integer) to authenticated;
grant execute on function public.admin_decide_place_request(uuid, boolean, text) to authenticated;
