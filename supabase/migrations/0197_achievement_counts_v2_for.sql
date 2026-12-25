-- The level beside other people's names, in the redesign's ten levels.
-- The twin of achievement_counts_for (the 1.3.x levels): the same 40-person
-- cap, the same rule that admins and organisation accounts show no level,
-- and the same callers. The app turns the counts into a level and shows only
-- that. Additive: the installed app keeps calling the old one.
create or replace function public.achievement_counts_v2_for(p_user_ids uuid[])
 returns table(user_id uuid, counts jsonb)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select p.id, achievement_counts_v2_of(p.id)
  from unnest(p_user_ids[1:40]) as u
  join profiles p on p.id = u
  where p.role in ('user', 'superuser');
$function$;

revoke all on function public.achievement_counts_v2_for(uuid[]) from public;
grant execute on function public.achievement_counts_v2_for(uuid[]) to anon, authenticated, service_role;
