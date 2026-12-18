-- Organisation accounts, the database half (owner said go 2026-12-18).
--
-- An organisation — a kommun, a club, a company — manages the public places it
-- has been verified to own. Built as the paid product it is meant to become,
-- but free for now: every organisation starts on plan 'pilot'.
--
-- The rules, as decided with the owner on 2026-12-17/18 (organisation_accounts_plan):
--   * Organisations are created by a LocaStar admin only, after verifying them
--     by email from their own domain plus a call through their switchboard.
--   * A place becomes an organisation's only when an admin assigns it. Being in
--     a kommun does not make a place the kommun's.
--   * Members are 'admin' (the organisation's shared, non-personal mailbox) or
--     'staff' (personal logins). Both may correct the facts and photos of their
--     organisation's places; neither may touch reviews or other places.
--   * Once an organisation manages a place, the person who added it can no
--     longer edit it, but keeps their "Added by" credit if they chose one.
--   * Members may not review places their organisation manages.
--   * When a plan ends, nothing is deleted: the organisation keeps its places
--     and its admin keeps basic editing; staff and statistics stop.
--
-- The activity log is NOT a new table: log_location_edited (0146) already
-- records every edit by anyone other than the creator, with who made it, and
-- log_photo_removal is widened below. The organisation dashboard will read
-- moderation_actions for its own places.

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------

create table public.organisations (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  name        text not null check (length(btrim(name)) between 2 and 120),
  kind        text not null default 'other' check (kind in ('kommun', 'company', 'association', 'other')),
  kommun_code text references public.kommuner(code),
  description text check (description is null or length(description) <= 2000),
  website     text check (website is null or length(website) <= 300),
  logo_path   text,
  -- What they pay for, and until when. Private: not in the column grant below.
  plan        text not null default 'pilot' check (plan in ('pilot', 'paid', 'ended')),
  plan_until  date,
  created_by  uuid,
  created_at  timestamptz not null default now()
);

alter table public.organisations enable row level security;
create policy "organisations are public" on public.organisations
  for select to anon, authenticated using (true);
-- Column list, not the whole table: plan and plan_until are commercial terms
-- between LocaStar and one customer, and nobody else's business. Members read
-- them through my_organisations(), admins through admin_list_organisations().
revoke all on public.organisations from anon, authenticated;
grant select (id, slug, name, kind, kommun_code, description, website, logo_path, created_at)
  on public.organisations to anon, authenticated;
grant all on public.organisations to service_role;

create table public.organisation_members (
  organisation_id uuid not null references public.organisations(id),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  role            text not null check (role in ('admin', 'staff')),
  added_by        uuid,
  created_at      timestamptz not null default now(),
  -- Leaving is a timestamp, not a lost row: the activity log names people who
  -- have since left, and "who was a member when" is the first question asked
  -- after a bad edit. Re-adding someone clears it.
  removed_at      timestamptz,
  primary key (organisation_id, user_id)
);
create index organisation_members_user_idx on public.organisation_members (user_id) where removed_at is null;

alter table public.organisation_members enable row level security;
revoke all on public.organisation_members from anon, authenticated;
grant select on public.organisation_members to authenticated;
grant all on public.organisation_members to service_role;
-- Writes only through the functions below.

alter table public.locations add column organisation_id uuid references public.organisations(id);
create index locations_organisation_idx on public.locations (organisation_id) where organisation_id is not null;

------------------------------------------------------------------------------
-- Who is who
------------------------------------------------------------------------------

-- An active member of this organisation, whatever its plan.
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organisation_members m
    where m.organisation_id = p_org and m.user_id = auth.uid() and m.removed_at is null
  );
$$;

-- May edit this organisation's places right now: its admin always (basic
-- editing survives a lapsed plan), its staff only while the plan runs.
create or replace function public.org_may_manage(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organisation_members m
    join organisations o on o.id = m.organisation_id
    where m.organisation_id = p_org and m.user_id = auth.uid() and m.removed_at is null
      and (m.role = 'admin' or o.plan <> 'ended')
  );
$$;

-- The place-level questions, for tables that only carry a location_id.
create or replace function public.manages_location(p_location_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from locations l
    where l.id = p_location_id and l.visibility = 'public'
      and l.organisation_id is not null and org_may_manage(l.organisation_id)
  );
$$;

create or replace function public.is_org_member_of_location(p_location_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from locations l
    where l.id = p_location_id and l.organisation_id is not null and is_org_member(l.organisation_id)
  );
$$;

-- Members see who else is in their organisation; admins see everyone.
create policy "organisation members see each other" on public.organisation_members
  for select to authenticated
  using ((select is_admin()) or is_org_member(organisation_id));

------------------------------------------------------------------------------
-- What members may do
------------------------------------------------------------------------------

alter policy "moderator or verified owner edit location" on public.locations
  rename to "moderator, verified owner or organisation edit location";
alter policy "moderator, verified owner or organisation edit location" on public.locations
  using (
    (is_moderator() and (visibility = 'public' or id in (select reported_location_ids())))
    or ((not is_banned()) and visibility = 'public'
        and ((claimed_by = auth.uid() and is_verified = true)
             or (organisation_id is not null and org_may_manage(organisation_id))))
  )
  with check (
    (is_moderator() and (visibility = 'public' or id in (select reported_location_ids())))
    or ((not is_banned()) and visibility = 'public'
        and ((claimed_by = auth.uid() and is_verified = true)
             or (organisation_id is not null and org_may_manage(organisation_id))))
  );

-- Adding a place for an organisation is only for its own members; everyone
-- else adds places that belong to nobody, as before.
alter policy "authenticated users submit locations" on public.locations
  with check (
    auth.uid() = created_by and status = 'active' and not is_banned()
    and (organisation_id is null or org_may_manage(organisation_id))
  );

alter policy "location owners tag their own locations" on public.location_categories
  using (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and (manages_location(location_id) or exists (
      select 1 from locations l
      where l.id = location_categories.location_id
        and (l.created_by = auth.uid()
             or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')))))
  )
  with check (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and (manages_location(location_id) or exists (
      select 1 from locations l
      where l.id = location_categories.location_id
        and (l.created_by = auth.uid()
             or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')))))
  );

alter policy "location owners remove their own tags" on public.location_categories
  using (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and (manages_location(location_id) or exists (
      select 1 from locations l
      where l.id = location_categories.location_id
        and (l.created_by = auth.uid()
             or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')))))
  );

alter policy "authenticated users add location photos" on public.location_photos
  with check (
    auth.uid() = user_id
    and not is_banned()
    and (moderator_may_see_location(location_id)
         or manages_location(location_id)
         or exists (
           select 1 from locations l
           where l.id = location_photos.location_id
             and (l.created_by = auth.uid()
                  or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))))
  );

-- Ordering, the cover photo, and removing any place photo on their own places
-- (owner 2026-12-17: whoever took it; logged, and a moderator can undo it).
alter policy "owners and moderators order photos" on public.location_photos
  using (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and manages_location(location_id))
    or exists (
      select 1 from locations l
      where l.id = location_photos.location_id
        and l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')
  )
  with check (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and manages_location(location_id))
    or exists (
      select 1 from locations l
      where l.id = location_photos.location_id
        and l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')
  );

-- A kommun's staff rating the kommun's own playground is not a review.
alter policy "authenticated users write reviews" on public.reviews
  with check (auth.uid() = user_id and not is_banned() and not is_org_member_of_location(location_id));

create or replace function public.set_photo_removed(
  p_location_photo_id uuid default null,
  p_review_photo_id uuid default null,
  p_removed boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  stamp timestamptz := case when p_removed then now() else null end;
begin
  if p_location_photo_id is not null then
    -- Moderators anywhere they may look; organisation members on their own
    -- places (0182). Review photos stay moderators' only: they belong to
    -- someone's review, not to the place.
    if not exists (
      select 1 from location_photos p
      where p.id = p_location_photo_id
        and ((is_moderator() and moderator_may_see_location(p.location_id))
             or (not is_banned() and manages_location(p.location_id)))
    ) then
      raise exception 'Not allowed';
    end if;
    update location_photos
       set removed_at = stamp, hidden_at = null
     where id = p_location_photo_id;
  end if;
  if p_review_photo_id is not null then
    if not is_moderator() or not exists (
      select 1 from review_photos rp
      join reviews r on r.id = rp.review_id
      where rp.id = p_review_photo_id and moderator_may_see_location(r.location_id)
    ) then
      raise exception 'Not allowed';
    end if;
    update review_photos
       set removed_at = stamp, hidden_at = null
     where id = p_review_photo_id;
  end if;
end;
$$;

-- Logged for organisation members too, so their admin and our moderators can
-- see — and undo — a photo someone else took being taken down.
create or replace function public.log_photo_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_json jsonb := to_jsonb(new);
  uploader uuid := (row_json->>'user_id')::uuid;
begin
  if (old.removed_at is null) = (new.removed_at is null) then
    return new;
  end if;

  if uploader is null and row_json ? 'review_id' then
    select r.user_id into uploader
    from reviews r
    where r.id = (row_json->>'review_id')::uuid;
  end if;

  if (is_moderator()
      or (row_json ? 'location_id' and manages_location((row_json->>'location_id')::uuid)))
     and uploader is distinct from auth.uid() then
    insert into moderation_actions (actor_id, actor_role, action, target_type, target_id, detail)
    values (
      auth.uid(),
      current_user_role(),
      'photo_removal_changed',
      tg_argv[0],
      new.id,
      jsonb_build_object(
        'from', case when old.removed_at is null then 'visible' else 'removed' end,
        'to', case when new.removed_at is null then 'visible' else 'removed' end,
        'storage_path', new.storage_path,
        'uploader_id', uploader,
        'location_id', row_json->>'location_id'
      )
    );
  end if;
  return new;
end;
$$;

-- The column guard (0144/0146/0176), with the organisation branches added.
create or replace function public.restrict_creator_location_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_credit boolean;
begin
  if coalesce(current_setting('locastar.rating_refresh', true), 'off') = 'on' then
    return new;
  end if;

  if coalesce(current_setting('locastar.account_delete', true), 'off') = 'on' then
    return new;
  end if;

  if auth.uid() is null then
    return new;
  end if;

  -- Only a LocaStar admin moves a place into or out of an organisation —
  -- superusers included in the "no", since it decides who controls a place.
  if new.organisation_id is distinct from old.organisation_id and not is_admin() then
    new.organisation_id := old.organisation_id;
  end if;

  if is_moderator() then
    return new;
  end if;

  -- Verified owners and the managing organisation's members: the facts, not
  -- the bookkeeping. (is_partner() used to sit here; retired in 0181.)
  if ((old.claimed_by = auth.uid() and old.is_verified = true)
      or (old.visibility = 'public' and old.organisation_id is not null and org_may_manage(old.organisation_id)))
     and not is_banned() then
    new.kind := old.kind;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.is_claimed := old.is_claimed;
    new.claimed_by := old.claimed_by;
    new.status := old.status;
    new.removed_at := old.removed_at;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    new.google_place_id := old.google_place_id;
    new.is_verified := old.is_verified;
    new.is_boosted := old.is_boosted;
    new.visibility := old.visibility;
    new.import_batch := old.import_batch;
    new.creator_visible := old.creator_visible;
    return new;
  end if;

  -- Whoever added a place an organisation now manages keeps exactly one
  -- thing: the choice to take their name off it (owner, 2026-12-17).
  if old.created_by = auth.uid() and old.organisation_id is not null then
    v_credit := old.creator_visible and new.creator_visible;
    new := old;
    new.creator_visible := v_credit;
    return new;
  end if;

  if old.created_by = auth.uid()
     and not is_banned() then
    new.kind := old.kind;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.is_claimed := old.is_claimed;
    new.claimed_by := old.claimed_by;
    new.status := old.status;
    new.removed_at := old.removed_at;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    new.google_place_id := old.google_place_id;
    new.is_verified := old.is_verified;
    new.is_boosted := old.is_boosted;
    new.creator_visible := old.creator_visible and new.creator_visible;
    return new;
  end if;

  if old.visibility = 'private'
     and is_event_cohost(old.id)
     and not is_banned() then
    new.kind := old.kind;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.is_claimed := old.is_claimed;
    new.claimed_by := old.claimed_by;
    new.status := old.status;
    new.removed_at := old.removed_at;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    new.google_place_id := old.google_place_id;
    new.is_verified := old.is_verified;
    new.is_boosted := old.is_boosted;
    new.visibility := old.visibility;
    new.import_batch := old.import_batch;
    new.creator_visible := old.creator_visible;
    new.guests_see_guest_list := old.guests_see_guest_list;
    new.guests_can_invite := old.guests_can_invite;
    return new;
  end if;

  new.kind := old.kind;
  new.name := old.name;
  new.description := old.description;
  new.address := old.address;
  new.city := old.city;
  new.country := old.country;
  new.geom := old.geom;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.is_claimed := old.is_claimed;
  new.claimed_by := old.claimed_by;
  new.phone := old.phone;
  new.email := old.email;
  new.website := old.website;
  new.hours := old.hours;
  new.status := old.status;
  new.removed_at := old.removed_at;
  new.avg_rating := old.avg_rating;
  new.review_count := old.review_count;
  new.google_place_id := old.google_place_id;
  new.is_verified := old.is_verified;
  new.visibility := old.visibility;
  new.expires_at := old.expires_at;
  new.is_boosted := old.is_boosted;
  new.other_category_detail := old.other_category_detail;
  new.hours_not_applicable := old.hours_not_applicable;
  new.creator_visible := old.creator_visible and new.creator_visible;

  return new;
end;
$$;

------------------------------------------------------------------------------
-- Statistics (0180) for organisations
------------------------------------------------------------------------------

-- Members see their places' numbers while the plan runs; this is the part an
-- organisation will pay for, so a lapsed plan is where it stops.
create or replace function public.may_see_location_stats(p_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
      or exists (
        select 1 from public.locations l
        where l.id = p_location_id
          and l.is_verified
          and l.claimed_by = auth.uid()
      )
      or exists (
        select 1 from public.locations l
        join public.organisations o on o.id = l.organisation_id
        where l.id = p_location_id
          and o.plan <> 'ended'
          and public.is_org_member(o.id)
      );
$$;

-- A member opening their own organisation's place is not a visitor either.
create or replace function public.record_location_event(p_location_id uuid, p_event text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := (now() at time zone 'Europe/Stockholm')::date;
begin
  if p_event not in ('app_view', 'web_view', 'directions', 'website', 'phone') then
    return;
  end if;

  if not exists (
    select 1 from locations l
    where l.id = p_location_id
      and l.visibility = 'public'
      and l.removed_at is null
      and (auth.uid() is null
           or (auth.uid() is distinct from l.claimed_by
               and auth.uid() is distinct from l.created_by
               and not (l.organisation_id is not null and is_org_member(l.organisation_id))))
  ) then
    return;
  end if;

  insert into location_daily_stats as s (location_id, day, app_views, web_views, directions, website_taps, phone_taps)
  values (
    p_location_id, v_day,
    (p_event = 'app_view')::int,
    (p_event = 'web_view')::int,
    (p_event = 'directions')::int,
    (p_event = 'website')::int,
    (p_event = 'phone')::int
  )
  on conflict (location_id, day) do update set
    app_views    = s.app_views    + excluded.app_views,
    web_views    = s.web_views    + excluded.web_views,
    directions   = s.directions   + excluded.directions,
    website_taps = s.website_taps + excluded.website_taps,
    phone_taps   = s.phone_taps   + excluded.phone_taps;
end;
$$;

------------------------------------------------------------------------------
-- For members
------------------------------------------------------------------------------

create or replace function public.my_organisations()
returns table (
  id uuid, slug text, name text, kind text, role text, plan text, plan_until date, place_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.slug, o.name, o.kind, m.role, o.plan, o.plan_until,
         (select count(*) from locations l where l.organisation_id = o.id and l.removed_at is null)
  from organisation_members m
  join organisations o on o.id = m.organisation_id
  where m.user_id = auth.uid() and m.removed_at is null
  order by o.name;
$$;

------------------------------------------------------------------------------
-- For LocaStar admins
------------------------------------------------------------------------------

create or replace function public.admin_list_organisations()
returns table (
  id uuid, slug text, name text, kind text, kommun_code text, plan text, plan_until date,
  created_at timestamptz, member_count bigint, place_count bigint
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
    select o.id, o.slug, o.name, o.kind, o.kommun_code, o.plan, o.plan_until, o.created_at,
           (select count(*) from organisation_members m where m.organisation_id = o.id and m.removed_at is null),
           (select count(*) from locations l where l.organisation_id = o.id and l.removed_at is null)
    from organisations o
    order by o.name;
end;
$$;

-- Creates the organisation with its first admin: the shared mailbox's
-- LocaStar account, which the organisation signed up for itself. We never
-- create the login or know its password.
create or replace function public.admin_create_organisation(
  p_name text, p_slug text, p_kind text, p_kommun_code text, p_admin_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = p_admin_user_id) then
    raise exception 'No such account';
  end if;

  insert into organisations (name, slug, kind, kommun_code, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), coalesce(p_kind, 'other'), nullif(p_kommun_code, ''), auth.uid())
  returning id into v_id;

  insert into organisation_members (organisation_id, user_id, role, added_by)
  values (v_id, p_admin_user_id, 'admin', auth.uid());

  perform log_moderation_action('organisation_created', 'organisation', v_id,
    jsonb_build_object('name', btrim(p_name), 'admin_user_id', p_admin_user_id));
  return v_id;
end;
$$;

create or replace function public.admin_set_organisation_plan(p_org uuid, p_plan text, p_until date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update organisations set plan = p_plan, plan_until = p_until where id = p_org;
  perform log_moderation_action('organisation_plan_changed', 'organisation', p_org,
    jsonb_build_object('plan', p_plan, 'until', p_until));
end;
$$;

-- Adds, re-adds or changes the role of a member.
create or replace function public.admin_set_organisation_member(p_org uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'staff') then
    raise exception 'Unknown role';
  end if;
  insert into organisation_members (organisation_id, user_id, role, added_by)
  values (p_org, p_user_id, p_role, auth.uid())
  on conflict (organisation_id, user_id) do update
    set role = excluded.role, removed_at = null, added_by = excluded.added_by;
  perform log_moderation_action('organisation_member_set', 'organisation', p_org,
    jsonb_build_object('user_id', p_user_id, 'role', p_role));
end;
$$;

create or replace function public.admin_end_organisation_membership(p_org uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update organisation_members set removed_at = now()
  where organisation_id = p_org and user_id = p_user_id and removed_at is null;
  perform log_moderation_action('organisation_member_ended', 'organisation', p_org,
    jsonb_build_object('user_id', p_user_id));
end;
$$;

-- Moves the ticked places to the organisation in one go. Public places only;
-- a place another organisation already manages is skipped, never taken —
-- two organisations wanting one place is a question for the owner to research.
-- Returns how many were moved.
create or replace function public.admin_assign_organisation_places(p_org uuid, p_location_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from organisations where id = p_org) then
    raise exception 'No such organisation';
  end if;
  update locations
     set organisation_id = p_org, is_verified = true
   where id = any (p_location_ids)
     and visibility = 'public'
     and (organisation_id is null or organisation_id = p_org);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The way back. A place keeps "verified" only if a person's single claim
-- verified it before.
create or replace function public.admin_release_organisation_places(p_org uuid, p_location_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update locations
     set organisation_id = null, is_verified = (claimed_by is not null)
   where id = any (p_location_ids) and organisation_id = p_org;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

------------------------------------------------------------------------------
-- Execute rights. revoke from public is not enough on its own: Supabase's
-- default privileges hand anon and authenticated EXECUTE on new functions.
------------------------------------------------------------------------------

-- The four helpers stay callable by anon on purpose: they sit inside policies
-- that anon reads through (location_categories has an ALL policy), where a
-- missing EXECUTE is an error, not a false. For anon they all answer false.
grant execute on function public.is_org_member(uuid) to anon;
grant execute on function public.org_may_manage(uuid) to anon;
grant execute on function public.manages_location(uuid) to anon;
grant execute on function public.is_org_member_of_location(uuid) to anon;
revoke execute on function public.my_organisations() from public, anon;
revoke execute on function public.admin_list_organisations() from public, anon;
revoke execute on function public.admin_create_organisation(text, text, text, text, uuid) from public, anon;
revoke execute on function public.admin_set_organisation_plan(uuid, text, date) from public, anon;
revoke execute on function public.admin_set_organisation_member(uuid, uuid, text) from public, anon;
revoke execute on function public.admin_end_organisation_membership(uuid, uuid) from public, anon;
revoke execute on function public.admin_assign_organisation_places(uuid, uuid[]) from public, anon;
revoke execute on function public.admin_release_organisation_places(uuid, uuid[]) from public, anon;

grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.org_may_manage(uuid) to authenticated;
grant execute on function public.manages_location(uuid) to authenticated;
grant execute on function public.is_org_member_of_location(uuid) to authenticated;
grant execute on function public.my_organisations() to authenticated;
grant execute on function public.admin_list_organisations() to authenticated;
grant execute on function public.admin_create_organisation(text, text, text, text, uuid) to authenticated;
grant execute on function public.admin_set_organisation_plan(uuid, text, date) to authenticated;
grant execute on function public.admin_set_organisation_member(uuid, uuid, text) to authenticated;
grant execute on function public.admin_end_organisation_membership(uuid, uuid) to authenticated;
grant execute on function public.admin_assign_organisation_places(uuid, uuid[]) to authenticated;
grant execute on function public.admin_release_organisation_places(uuid, uuid[]) to authenticated;
