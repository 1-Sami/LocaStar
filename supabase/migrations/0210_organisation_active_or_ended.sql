-- An organisation is Active or Ended; no plans, no end date (owner,
-- 2026-12-28). "Paid" belonged to a payment model that is not happening yet,
-- and the optional end date was a risk: nothing acted on it today, but a date
-- invites a job that ends an organisation by itself, and Ended stops its staff
-- and statistics. Ending is now only ever someone's choice.
--
-- The column keeps its name, plan, because the app on phones reads it (it
-- only asks whether it is 'ended', which keeps working). pilot and paid
-- become active; LocaStar was the only organisation, on pilot. plan_until is
-- emptied and held empty; the column itself goes in the website rebuild.
-- What Ended means is unchanged: org_may_manage, may_see_location_stats,
-- organisation_place_stats and org_request_places already compare with 'ended'.

alter table public.organisations drop constraint organisations_plan_check;
update public.organisations set plan = 'active' where plan in ('pilot', 'paid');
update public.organisations set plan_until = null where plan_until is not null;
alter table public.organisations
  alter column plan set default 'active',
  add constraint organisations_plan_check check (plan in ('active', 'ended')),
  add constraint organisations_no_end_date check (plan_until is null);

create or replace function public.admin_set_organisation_plan(p_org uuid, p_plan text, p_until date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_plan not in ('active', 'ended') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  -- p_until is ignored: an organisation no longer ends on a date (0210). The
  -- parameter stays so the deployed website keeps calling this unchanged.
  update organisations set plan = p_plan, plan_until = null where id = p_org;
  perform log_moderation_action('organisation_plan_changed', 'organisation', p_org,
    jsonb_build_object('plan', p_plan));
end;
$function$;
