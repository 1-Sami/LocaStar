-- Pick of the week chooses itself (owner, 2026-12-31). Applied as two
-- migrations the same day (auto_weekly_pick, then auto_weekly_pick_places_only
-- after a test picked an event); this file is the final state of both.
--
-- Until now an admin had to plan every pick, and none ever had, so Home always
-- showed its fallback (home_heroes, 0219). Now a nightly job fills any week
-- that has no pick:
--
--   * a place (not an event, which could end mid-week), active and public,
--     rated 4 stars or more, with a visible photo (a big card without one is
--     an empty box), fitting the season the way home_heroes reads it
--     (tagged for it, or for neither = all year; summer is April-September,
--     as currentSeason in apps/web/src/lib/home.ts);
--   * the one picked longest ago first, never-picked first of all, so every
--     place gets a turn before any repeats;
--   * Monday to Sunday, Stockholm dates;
--   * never marked as an ad.
--
-- An admin's own pick wins: a week that already has any pick, even for one
-- day, is left alone. `auto` marks the rows this job wrote, for when the rule
-- changes with ads and organisations (owner: "we will change the behaviour
-- when we start adding ads and organisations").
--
-- Both the app (fetchWeeklyPick) and the website (home_heroes) already read
-- weekly_picks, so neither needed new code. Runs daily at 23:05 UTC, which is
-- just after midnight in Stockholm in both summer and winter, so a new week's
-- pick is there from its first hour. The 2026-12-28 week was filled at once.

alter table public.weekly_picks add column auto boolean not null default false;

create or replace function public.auto_weekly_pick(p_today date default (now() at time zone 'Europe/Stockholm')::date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_monday date := p_today - (extract(isodow from p_today)::int - 1);
  v_sunday date := p_today - (extract(isodow from p_today)::int - 1) + 6;
  v_winter boolean := extract(month from p_today) not between 4 and 9;
  v_pick uuid;
begin
  if exists (select 1 from public.weekly_picks w where w.starts_on <= v_sunday and w.ends_on >= v_monday) then
    return null;
  end if;

  select l.id into v_pick
    from public.locations l
   where l.kind = 'place'
     and l.status = 'active' and l.visibility = 'public' and l.removed_at is null
     and l.review_count > 0 and l.avg_rating >= 4
     and exists (select 1 from public.location_photos p
                  where p.location_id = l.id and p.removed_at is null and p.hidden_at is null)
     and ((case when v_winter then coalesce(l.available_winter, false) else coalesce(l.available_summer, false) end)
          or (not coalesce(l.available_winter, false) and not coalesce(l.available_summer, false)))
   order by (select max(w.starts_on) from public.weekly_picks w where w.location_id = l.id) asc nulls first,
            l.avg_rating desc, l.review_count desc, l.id
   limit 1;

  if v_pick is null then
    return null;
  end if;

  insert into public.weekly_picks (location_id, starts_on, ends_on, is_ad, auto)
  values (v_pick, v_monday, v_sunday, false, true);
  return v_pick;
end;
$function$;

-- Only the cron job (postgres) runs it. Revoking from public alone leaves
-- anon and authenticated their own grants; that has leaked functions twice.
revoke execute on function public.auto_weekly_pick(date) from public, anon, authenticated;
grant execute on function public.auto_weekly_pick(date) to service_role;

select cron.schedule('auto-weekly-pick', '5 23 * * *', $cron$select public.auto_weekly_pick()$cron$);

select public.auto_weekly_pick();
