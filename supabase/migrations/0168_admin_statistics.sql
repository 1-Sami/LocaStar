-- The numbers behind /admin/stats, for Admins only.
--
-- The owner asked (2026-12-09) for a page to follow how LocaStar is used: new
-- users, deleted accounts, new events, the most active members, what people
-- care about. Agreed: the first version uses only what the database already
-- records. Searches and time spent in the app are recorded nowhere, and
-- starting to would be new data collection — a privacy-policy change and new
-- answers on both stores' privacy forms — so they are not here.
--
-- One exception, and it records nothing about anyone: deleted accounts were
-- not counted at all. Deletion removes the profile and anonymises everything
-- the person wrote (0071), which is the point of it, and it left no trace that
-- an account had existed. account_deletions keeps one timestamp per deletion
-- and nothing else — no id, no name, no email — so it can say "3 accounts
-- were deleted last week" and can never say whose.

create table if not exists public.account_deletions (
  deleted_at timestamptz not null default now()
);

-- Bookkeeping, not data anyone reads through the API: only the function below
-- reads it, as its owner. The same shape as the backfill tables (0133, 0137).
alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from anon, authenticated;

create or replace function public.count_account_deletion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into account_deletions default values;
  return old;
end;
$$;

drop trigger if exists profiles_count_deletion on public.profiles;
create trigger profiles_count_deletion
after delete on public.profiles
for each row execute function public.count_account_deletion();

/*
 * Everything the statistics page shows, in one round trip.
 *
 * SECURITY DEFINER because it reads auth.users (sign-in times) and counts
 * across every account, and RLS would rightly hide most of that from any one
 * caller. The is_admin() check is therefore the only thing standing between
 * this and the world: it raises rather than returning an empty result, so a
 * mistake shows as an error, not as a quietly blank page.
 *
 * "Added by people" excludes the OpenStreetMap imports (import_batch set, no
 * creator) — 8,000 rows from one afternoon would bury every real number.
 */
create or replace function public.admin_statistics(weeks integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  since timestamptz := date_trunc('week', now()) - make_interval(weeks => greatest(1, least(weeks, 52)) - 1);
  recent timestamptz := now() - interval '90 days';
  result jsonb;
begin
  if not is_admin() then
    raise exception 'Only admins can read statistics' using errcode = '42501';
  end if;

  with
  added as (
    select l.id, l.kind, l.created_by, l.created_at, l.city
    from locations l
    where l.created_by is not null and l.import_batch is null
  ),
  photos as (
    select lp.user_id, lp.created_at from location_photos lp where lp.user_id is not null
    union all
    select r.user_id, r.created_at
    from review_photos rp join reviews r on r.id = rp.review_id
    where r.user_id is not null
  ),
  week_list as (
    select generate_series(since, date_trunc('week', now()), interval '1 week') as week
  ),
  weekly as (
    select jsonb_agg(jsonb_build_object(
      'week', to_char(w.week, 'YYYY-MM-DD'),
      'newUsers', (select count(*) from auth.users u where date_trunc('week', u.created_at) = w.week),
      'deletedAccounts', (select count(*) from account_deletions d where date_trunc('week', d.deleted_at) = w.week),
      'places', (select count(*) from added a where a.kind = 'place' and date_trunc('week', a.created_at) = w.week),
      'events', (select count(*) from added a where a.kind = 'activity' and date_trunc('week', a.created_at) = w.week),
      'reviews', (select count(*) from reviews r where r.user_id is not null and date_trunc('week', r.created_at) = w.week),
      'photos', (select count(*) from photos ph where date_trunc('week', ph.created_at) = w.week)
    ) order by w.week) as rows
    from week_list w
  ),
  contributions as (
    select created_by as user_id, created_at,
           case when kind = 'place' then 1 else 0 end as places,
           case when kind = 'activity' then 1 else 0 end as events,
           0 as reviews, 0 as photos
    from added
    union all
    select user_id, created_at, 0, 0, 1, 0 from reviews where user_id is not null
    union all
    select user_id, created_at, 0, 0, 0, 1 from photos
  ),
  members as (
    select c.user_id,
           sum(c.places) as places, sum(c.events) as events,
           sum(c.reviews) as reviews, sum(c.photos) as photos,
           count(*) as total,
           count(*) filter (where c.created_at >= now() - interval '30 days') as last30
    from contributions c
    group by c.user_id
  ),
  interest as (
    -- What people care about, from what they do: saving a place, reviewing
    -- it, adding one. Each counts once; no weighting pretends to more
    -- precision than three small numbers have.
    select s.location_id, 'save' as what from saves s where s.created_at >= recent
    union all
    select r.location_id, 'review' from reviews r where r.created_at >= recent
    union all
    select a.id, 'added' from added a where a.created_at >= recent
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'since', since,
    'users', jsonb_build_object(
      'total', (select count(*) from auth.users),
      'active7', (select count(*) from auth.users where last_sign_in_at >= now() - interval '7 days'),
      'active30', (select count(*) from auth.users where last_sign_in_at >= now() - interval '30 days'),
      'android', (select count(distinct user_id) from device_tokens where platform = 'android'),
      'ios', (select count(distinct user_id) from device_tokens where platform = 'ios'),
      'deletedTotal', (select count(*) from account_deletions),
      'deletionsCountedSince', '2026-12-16'
    ),
    'totals', jsonb_build_object(
      'places', (select count(*) from added where kind = 'place'),
      'events', (select count(*) from added where kind = 'activity'),
      'reviews', (select count(*) from reviews where user_id is not null),
      'photos', (select count(*) from photos),
      'saves', (select count(*) from saves),
      'publicLists', (select count(*) from lists where is_public),
      'openReports', (select count(*) from location_reports where status = 'open')
                   + (select count(*) from review_reports where status = 'open')
                   + (select count(*) from list_reports where status = 'open'),
      'openFeedback', (select count(*) from feedback where done_at is null)
    ),
    'weekly', coalesce((select rows from weekly), '[]'::jsonb),
    'topMembers30', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.last30 desc, t.total desc)
      from (
        select p.username, p.role::text as role, m.places, m.events, m.reviews, m.photos, m.total, m.last30
        from members m join profiles p on p.id = m.user_id
        where m.last30 > 0
        order by m.last30 desc, m.total desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'topMembersAll', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.total desc)
      from (
        select p.username, p.role::text as role, m.places, m.events, m.reviews, m.photos, m.total, m.last30
        from members m join profiles p on p.id = m.user_id
        order by m.total desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'categories90', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.total desc)
      from (
        select c.slug, c.name,
               count(*) filter (where i.what = 'save') as saves,
               count(*) filter (where i.what = 'review') as reviews,
               count(*) filter (where i.what = 'added') as added,
               count(*) as total
        from interest i
        join location_categories lc on lc.location_id = i.location_id
        join categories c on c.id = lc.category_id
        group by c.slug, c.name
        order by count(*) desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'towns90', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.total desc)
      from (
        select l.city,
               count(*) filter (where i.what = 'save') as saves,
               count(*) filter (where i.what = 'review') as reviews,
               count(*) filter (where i.what = 'added') as added,
               count(*) as total
        from interest i join locations l on l.id = i.location_id
        where l.city is not null
        group by l.city
        order by count(*) desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'mostSaved', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.saves desc)
      from (
        select l.id, l.name, l.city, l.kind::text as kind, count(*) as saves
        from saves s join locations l on l.id = s.location_id
        where l.visibility = 'public'
        group by l.id, l.name, l.city, l.kind
        order by count(*) desc
        limit 10
      ) t
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

-- anon and authenticated keep EXECUTE on a new SECURITY DEFINER function
-- unless it is taken away by name; revoking from public alone is not enough.
revoke execute on function public.admin_statistics(integer) from public, anon;
grant execute on function public.admin_statistics(integer) to authenticated;
revoke execute on function public.count_account_deletion() from public, anon, authenticated;
