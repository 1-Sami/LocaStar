-- The big cards at the top of Home, decided here rather than in each page
-- (owner, 2026-12-29; the rule is on the mockup's "Pick of the week" page).
--
--   1. This week's picks, in the order they were planned: weekly_picks whose
--      dates include today, on an active public place that fits the season.
--   2. When nothing is planned: the most liked place of the season.
--   Only places with a photo — a big card without one is an empty box.
--
-- "Fits the season": tagged for it, or tagged for neither, which means all
-- year (season backfill, 0137: all-year places stay untagged on purpose).
-- The fallback prefers places tagged for this very season, so it reads as a
-- winter pick in winter rather than a random all-year place.
--
-- Likes are counted, never shown: the function returns the place, never who
-- liked it. Ties — and with a handful of likes most places tie at zero — go
-- to the better rating, then more reviews.
--
-- The website fills the remaining cards with the best-rated places that have
-- a photo, as the app does with the ones near you.

create or replace function public.home_heroes(p_today date, p_season text, p_limit integer default 4)
returns table (location_id uuid, label text, is_ad boolean)
language sql
stable
security definer
set search_path = ''
as $function$
  with fits as (
    select l.id,
           case when p_season = 'winter' then l.available_winter else l.available_summer end as tagged,
           (not l.available_winter and not l.available_summer) as all_year,
           l.avg_rating, l.review_count
    from public.locations l
    where l.status = 'active' and l.visibility = 'public' and l.removed_at is null
      and exists (select 1 from public.location_photos p
                  where p.location_id = l.id and p.removed_at is null and p.hidden_at is null)
  ),
  picks as (
    select w.location_id, 'pick'::text as label, w.is_ad,
           row_number() over (order by w.starts_on, w.created_at) as ord
    from public.weekly_picks w
    join fits f on f.id = w.location_id
    where w.starts_on <= p_today and w.ends_on >= p_today
      and (f.tagged or f.all_year)
  ),
  fallback as (
    select f.id as location_id, 'season'::text as label, false as is_ad
    from fits f
    left join public.saves s on s.location_id = f.id and s.kind = 'favorite'
    where (f.tagged or f.all_year)
      and not exists (select 1 from picks)
    group by f.id, f.tagged, f.avg_rating, f.review_count
    order by count(s.id) desc, f.tagged desc, f.avg_rating desc nulls last, f.review_count desc, f.id
    limit 1
  )
  select location_id, label, is_ad from (
    select location_id, label, is_ad, ord from picks
    union all
    select location_id, label, is_ad, 0 from fallback
  ) x
  order by ord
  limit greatest(least(coalesce(p_limit, 4), 10), 1);
$function$;

revoke execute on function public.home_heroes(date, text, integer) from public;
grant execute on function public.home_heroes(date, text, integer) to anon, authenticated, service_role;
