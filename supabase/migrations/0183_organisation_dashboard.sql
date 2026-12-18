-- The organisation dashboard's half of the database (0182 was the model).
--
-- Invitations, not additions: an organisation's admin names a LocaStar account
-- and that person accepts before anything changes for them. Being a member is
-- not neutral — it lets you edit the organisation's places, and it stops you
-- reviewing them and being counted as a visitor — so nobody should find
-- themselves inside an organisation they never agreed to join. Memberships a
-- LocaStar admin sets are accepted at once: that admin has already verified
-- the organisation by email and phone.
--
-- The activity log reads moderation_actions (location_edited from 0146,
-- photo_removal_changed widened in 0182) for the organisation's own places.
-- Staff reports are the organisation's members' ordinary reports — nothing new
-- is collected; the admin just gets to see what their own people flagged.

alter table public.organisation_members add column accepted_at timestamptz default now();
update public.organisation_members set accepted_at = created_at where accepted_at is null;

create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organisation_members m
    where m.organisation_id = p_org and m.user_id = auth.uid()
      and m.removed_at is null and m.accepted_at is not null
  );
$$;

create or replace function public.org_may_manage(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organisation_members m
    join organisations o on o.id = m.organisation_id
    where m.organisation_id = p_org and m.user_id = auth.uid()
      and m.removed_at is null and m.accepted_at is not null
      and (m.role = 'admin' or o.plan <> 'ended')
  );
$$;

-- The organisation's own admin, whatever the plan.
create or replace function public.is_org_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organisation_members m
    where m.organisation_id = p_org and m.user_id = auth.uid() and m.role = 'admin'
      and m.removed_at is null and m.accepted_at is not null
  );
$$;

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
  where m.user_id = auth.uid() and m.removed_at is null and m.accepted_at is not null
  order by o.name;
$$;

-- A LocaStar admin adding someone means it: accepted on the spot, pending
-- invitation or not.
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
  insert into organisation_members (organisation_id, user_id, role, added_by, accepted_at)
  values (p_org, p_user_id, p_role, auth.uid(), now())
  on conflict (organisation_id, user_id) do update
    set role = excluded.role, removed_at = null, added_by = excluded.added_by,
        accepted_at = coalesce(organisation_members.accepted_at, now());
  perform log_moderation_action('organisation_member_set', 'organisation', p_org,
    jsonb_build_object('user_id', p_user_id, 'role', p_role));
end;
$$;

------------------------------------------------------------------------------
-- Members, from the organisation's side
------------------------------------------------------------------------------

-- Staff only: a second admin is a LocaStar admin's decision, because the admin
-- is meant to be the organisation's shared mailbox, not a person.
create or replace function public.org_invite_member(p_org uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row organisation_members%rowtype;
begin
  if not is_org_admin(p_org) or is_banned() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = p_user_id) then
    raise exception 'No such account';
  end if;

  select * into v_row from organisation_members where organisation_id = p_org and user_id = p_user_id;
  if found and v_row.removed_at is null and v_row.accepted_at is not null then
    return 'already';
  end if;

  insert into organisation_members (organisation_id, user_id, role, added_by, accepted_at)
  values (p_org, p_user_id, 'staff', auth.uid(), null)
  on conflict (organisation_id, user_id) do update
    set role = 'staff', removed_at = null, accepted_at = null, added_by = auth.uid(), created_at = now();

  perform log_moderation_action('organisation_member_invited', 'organisation', p_org,
    jsonb_build_object('user_id', p_user_id));
  return 'invited';
end;
$$;

-- The invited person answers. Declining leaves a removed row, so the admin
-- sees the invitation was turned down rather than lost.
create or replace function public.org_respond_invitation(p_org uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update organisation_members
     set accepted_at = case when p_accept then now() else null end,
         removed_at  = case when p_accept then null else now() end
   where organisation_id = p_org and user_id = auth.uid()
     and removed_at is null and accepted_at is null;
  if not found then
    raise exception 'No invitation';
  end if;
end;
$$;

-- An organisation's admin ends a staff membership (or withdraws an
-- invitation); staff may leave on their own. Admin memberships are ended by a
-- LocaStar admin only — otherwise a shared login could lock itself out.
create or replace function public.org_end_membership(p_org uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (is_org_admin(p_org) or p_user_id = auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update organisation_members set removed_at = now()
   where organisation_id = p_org and user_id = p_user_id and role = 'staff' and removed_at is null;
  if not found then
    raise exception 'Not a staff member';
  end if;
  perform log_moderation_action('organisation_member_ended', 'organisation', p_org,
    jsonb_build_object('user_id', p_user_id));
end;
$$;

create or replace function public.my_org_invitations()
returns table (organisation_id uuid, name text, slug text, invited_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.name, o.slug, m.created_at
  from organisation_members m
  join organisations o on o.id = m.organisation_id
  where m.user_id = auth.uid() and m.removed_at is null and m.accepted_at is null
  order by m.created_at;
$$;

create or replace function public.org_update_profile(p_org uuid, p_description text, p_website text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_org_admin(p_org) or is_banned() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update organisations
     set description = nullif(btrim(p_description), ''),
         website = nullif(btrim(p_website), '')
   where id = p_org;
end;
$$;

------------------------------------------------------------------------------
-- What the dashboard reads
------------------------------------------------------------------------------

-- Every place's totals over the last p_days, one row per place, busiest first.
create or replace function public.organisation_place_stats(p_org uuid, p_days integer default 30)
returns table (
  location_id uuid, name text, kind text, avg_rating numeric, review_count integer,
  views bigint, app_views bigint, web_views bigint, directions bigint, website_taps bigint, phone_taps bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from date := (now() at time zone 'Europe/Stockholm')::date - (least(greatest(coalesce(p_days, 30), 1), 400) - 1);
begin
  if not (is_admin() or (is_org_member(p_org) and exists (select 1 from organisations where id = p_org and plan <> 'ended'))) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select l.id, l.name, l.kind::text, l.avg_rating::numeric, l.review_count::integer,
           coalesce(sum(s.app_views + s.web_views), 0)::bigint,
           coalesce(sum(s.app_views), 0)::bigint,
           coalesce(sum(s.web_views), 0)::bigint,
           coalesce(sum(s.directions), 0)::bigint,
           coalesce(sum(s.website_taps), 0)::bigint,
           coalesce(sum(s.phone_taps), 0)::bigint
    from locations l
    left join location_daily_stats s on s.location_id = l.id and s.day >= v_from
    where l.organisation_id = p_org and l.removed_at is null
    group by l.id
    order by 6 desc, l.name;
end;
$$;

-- Who changed what on the organisation's places, newest first. For the
-- organisation's admin (and LocaStar admins): staff answer to the admin, and
-- moderators' changes to the organisation's places are its business too.
create or replace function public.organisation_activity(p_org uuid, p_limit integer default 50)
returns table (
  created_at timestamptz, actor_username text, action text,
  location_id uuid, location_name text, detail jsonb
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
    select a.created_at, p.username, a.action, l.id, l.name, a.detail
    from moderation_actions a
    join locations l on l.id = case
      when a.action = 'location_edited' then a.target_id
      when a.action = 'photo_removal_changed' then nullif(a.detail->>'location_id', '')::uuid
    end
    left join profiles p on p.id = a.actor_id
    where a.action in ('location_edited', 'photo_removal_changed')
      and l.organisation_id = p_org
    order by a.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Reports filed by the organisation's members (current or former), about any
-- place or review — "reported by your staff", with where each one stands.
create or replace function public.organisation_staff_reports(p_org uuid, p_limit integer default 50)
returns table (
  created_at timestamptz, reporter_username text, kind text, reason text, details text,
  status text, location_id uuid, location_name text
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
    select * from (
      select r.created_at, p.username, 'place'::text, r.reason, r.details, r.status::text, l.id, l.name
      from location_reports r
      join organisation_members m on m.organisation_id = p_org and m.user_id = r.reporter_id
      join locations l on l.id = r.location_id
      left join profiles p on p.id = r.reporter_id
      where r.created_at >= m.created_at
      union all
      select r.created_at, p.username, 'review'::text, r.reason, r.details, r.status::text, l.id, l.name
      from review_reports r
      join organisation_members m on m.organisation_id = p_org and m.user_id = r.reporter_id
      join reviews v on v.id = r.review_id
      join locations l on l.id = v.location_id
      left join profiles p on p.id = r.reporter_id
      where r.created_at >= m.created_at
    ) x
    order by 1 desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

------------------------------------------------------------------------------
-- Execute rights
------------------------------------------------------------------------------

grant execute on function public.is_org_admin(uuid) to anon;
revoke execute on function public.org_invite_member(uuid, uuid) from public, anon;
revoke execute on function public.org_respond_invitation(uuid, boolean) from public, anon;
revoke execute on function public.org_end_membership(uuid, uuid) from public, anon;
revoke execute on function public.my_org_invitations() from public, anon;
revoke execute on function public.org_update_profile(uuid, text, text) from public, anon;
revoke execute on function public.organisation_place_stats(uuid, integer) from public, anon;
revoke execute on function public.organisation_activity(uuid, integer) from public, anon;
revoke execute on function public.organisation_staff_reports(uuid, integer) from public, anon;

grant execute on function public.is_org_admin(uuid) to authenticated;
grant execute on function public.org_invite_member(uuid, uuid) to authenticated;
grant execute on function public.org_respond_invitation(uuid, boolean) to authenticated;
grant execute on function public.org_end_membership(uuid, uuid) to authenticated;
grant execute on function public.my_org_invitations() to authenticated;
grant execute on function public.org_update_profile(uuid, text, text) to authenticated;
grant execute on function public.organisation_place_stats(uuid, integer) to authenticated;
grant execute on function public.organisation_activity(uuid, integer) to authenticated;
grant execute on function public.organisation_staff_reports(uuid, integer) to authenticated;
