-- The Privacy Policy has promised since August that records of moderation
-- decisions are kept "for up to two years", but nothing ever deleted them: the
-- log, warnings, bans and handled reports were kept forever. This is the job
-- that keeps the promise (owner, 2026-12-28: two years, built now).
--
-- One exception, written into the policy at the same time: a ban that is still
-- in force is kept for as long as it lasts. The reason for a lifetime ban lives
-- on its row in user_bans, not only in the log, so deleting the log entry does
-- not lose it; deleting the ban itself would lift it. A suggested ban nobody
-- has answered yet counts as in force here, since it is not decided.
--
-- Appeals go with their ban (ban_appeals cascades). Report credits do not
-- point at a report, so points earned from a deleted report stay.
--
-- When this was written the oldest record was from 2026-08-14, so the first
-- run that deletes anything is in August 2028.

create or replace function public.purge_old_moderation_records()
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from moderation_actions where created_at < now() - interval '2 years';

  delete from user_warnings where created_at < now() - interval '2 years';

  delete from user_bans b
  where b.created_at < now() - interval '2 years'
    and not (b.status in ('active', 'pending') and (b.expires_at is null or b.expires_at > now()));

  delete from location_reports
  where status <> 'open' and coalesce(resolved_at, created_at) < now() - interval '2 years';
  delete from review_reports
  where status <> 'open' and coalesce(resolved_at, created_at) < now() - interval '2 years';
  delete from list_reports
  where status <> 'open' and coalesce(resolved_at, created_at) < now() - interval '2 years';
$function$;

revoke execute on function public.purge_old_moderation_records() from public, anon, authenticated;

select cron.schedule(
  'purge-old-moderation-records',
  '50 4 * * *',
  'select public.purge_old_moderation_records()'
);
