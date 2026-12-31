-- Second half of 0241, applied the same day: a test run picked an event
-- (Stockholmsjul 2026), which could end mid-week while it is the pick, so
-- the job takes places only (kind = 'place'). 0241 already carries this final
-- body; this file repeats it so the repo lists every applied migration.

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
