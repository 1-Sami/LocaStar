-- Per-place daily counts: views in the app, views on the website, and taps on
-- directions, website and phone.
--
-- Why now, long before anyone pays to see them: organisation accounts are
-- planned as a paid service whose main value is "how is my place doing", and a
-- view that was not counted can never be counted afterwards. Saves, list adds
-- and reviews carry their own dates and can be charted retroactively; views
-- cannot. Every month this waits is a month an organisation's dashboard starts
-- out empty.
--
-- Totals only. Nothing here says who looked, from where, or on what device —
-- one row per place per day, a handful of integers. That is the whole privacy
-- design: there is nothing in it about a person to leak, export or delete.
--
-- Counts are indicative, not audited: anyone can call record_location_event,
-- and there is no identity to deduplicate on without storing one. The clients
-- count a place once per day per session, and the website endpoint drops known
-- bots; a determined person could still inflate a number. Do not present these
-- as exact to a paying customer.

create table public.location_daily_stats (
  location_id  uuid not null references public.locations(id) on delete cascade,
  day          date not null,
  app_views    integer not null default 0,
  web_views    integer not null default 0,
  directions   integer not null default 0,
  website_taps integer not null default 0,
  phone_taps   integer not null default 0,
  primary key (location_id, day)
);

alter table public.location_daily_stats enable row level security;
-- No policies and no grants: nobody reads or writes this table through the
-- API. Writes go through record_location_event, reads through
-- location_stats, both SECURITY DEFINER.
revoke all on public.location_daily_stats from anon, authenticated;

-- Who may see a place's numbers. Its own function so organisation accounts can
-- widen it to their members in one place, and so charging later is one more
-- condition here rather than a hunt through every reader.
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
      );
$$;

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

  -- Public places only: a private event's host does not need a view counter,
  -- and counting would confirm to a stranger that an id exists.
  -- The owner and the creator looking at their own place are not visitors;
  -- left in, the person most likely to open a page twenty times a day is the
  -- one reading the number.
  if not exists (
    select 1 from locations l
    where l.id = p_location_id
      and l.visibility = 'public'
      and l.removed_at is null
      and (auth.uid() is null
           or (auth.uid() is distinct from l.claimed_by and auth.uid() is distinct from l.created_by))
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

-- Days with no activity have no row; the reader fills them in so a chart has
-- every day, not only the busy ones.
create or replace function public.location_stats(p_location_id uuid, p_days integer default 30)
returns table (
  day date,
  app_views integer,
  web_views integer,
  directions integer,
  website_taps integer,
  phone_taps integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 400);
begin
  if not may_see_location_stats(p_location_id) then
    raise exception 'Not allowed to see statistics for this place' using errcode = '42501';
  end if;

  return query
    select d::date,
           coalesce(s.app_views, 0),
           coalesce(s.web_views, 0),
           coalesce(s.directions, 0),
           coalesce(s.website_taps, 0),
           coalesce(s.phone_taps, 0)
    from generate_series(v_today - (v_days - 1), v_today, interval '1 day') d
    left join location_daily_stats s
      on s.location_id = p_location_id and s.day = d::date
    order by 1;
end;
$$;

-- revoke from public is not enough: anon and authenticated keep EXECUTE on new
-- SECURITY DEFINER functions through Supabase's default privileges.
revoke execute on function public.may_see_location_stats(uuid) from public, anon;
revoke execute on function public.record_location_event(uuid, text) from public;
revoke execute on function public.location_stats(uuid, integer) from public, anon;
grant execute on function public.may_see_location_stats(uuid) to authenticated;
grant execute on function public.record_location_event(uuid, text) to anon, authenticated;
grant execute on function public.location_stats(uuid, integer) to authenticated;
