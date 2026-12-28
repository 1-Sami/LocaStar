-- Names leave only the notes connected to the person (owner, 2026-12-28).
--
-- 0206 replaced a deleted account's username anywhere in any note, so a user
-- called "park" would have turned "removed the park bench" into "removed the
-- [deleted] bench" across the whole log. Now only notes connected to that
-- person are touched:
--   * log entries about their account, about something they made (place,
--     event, review, photo, list), about a report connected to them, or
--     whose details name their account;
--   * reports they sent, and reports about something they made.
--
-- "Something they made" has to be found before the delete: afterwards their
-- reviews, places and photos no longer point at them (SET NULL). So this runs
-- BEFORE DELETE now, and clears the IDs last, after the names.

create or replace function public.scrub_deleted_account_from_log()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  quoted text := '"' || old.id::text || '"';
  made uuid[];
  reports uuid[];
  entries uuid[];
  nm text;
  pat text;
begin
  made := array(
    select id from locations where created_by = old.id
    union all select id from reviews where user_id = old.id
    union all select id from location_photos where user_id = old.id
    union all select rp.id from review_photos rp join reviews r on r.id = rp.review_id where r.user_id = old.id
    union all select id from lists where user_id = old.id
  );
  reports := array(
    select id from location_reports
    where reporter_id = old.id or location_id = any(made) or location_photo_id = any(made)
    union all
    select id from review_reports
    where reporter_id = old.id or review_id = any(made) or review_photo_id = any(made)
    union all
    select id from list_reports
    where reporter_id = old.id or list_id = any(made)
  );
  entries := array(
    select id from moderation_actions
    where (target_type = 'user' and target_id = old.id)
       or target_id = any(made)
       or target_id = any(reports)
       or detail::text like '%' || old.id::text || '%'
  );

  foreach nm in array array[old.username, old.display_name] loop
    continue when nm is null or length(btrim(nm)) < 3;
    -- Whole words only, any case, the name's own characters escaped.
    pat := '\m' || regexp_replace(btrim(nm), '([^[:alnum:]_])', '\\\1', 'g') || '\M';

    update moderation_actions
    set detail = detail
      || case when jsonb_typeof(detail->'reason') = 'string'
              then jsonb_build_object('reason', regexp_replace(detail->>'reason', pat, '[deleted]', 'gi'))
              else '{}'::jsonb end
      || case when jsonb_typeof(detail->'note') = 'string'
              then jsonb_build_object('note', regexp_replace(detail->>'note', pat, '[deleted]', 'gi'))
              else '{}'::jsonb end
    where id = any(entries)
      and (coalesce(detail->>'reason', '') ~* pat or coalesce(detail->>'note', '') ~* pat);

    update location_reports
    set details = regexp_replace(details, pat, '[deleted]', 'gi'),
        resolution_note = regexp_replace(resolution_note, pat, '[deleted]', 'gi')
    where id = any(reports) and (coalesce(details, '') ~* pat or coalesce(resolution_note, '') ~* pat);
    update review_reports
    set details = regexp_replace(details, pat, '[deleted]', 'gi'),
        resolution_note = regexp_replace(resolution_note, pat, '[deleted]', 'gi')
    where id = any(reports) and (coalesce(details, '') ~* pat or coalesce(resolution_note, '') ~* pat);
    update list_reports
    set details = regexp_replace(details, pat, '[deleted]', 'gi'),
        resolution_note = regexp_replace(resolution_note, pat, '[deleted]', 'gi')
    where id = any(reports) and (coalesce(details, '') ~* pat or coalesce(resolution_note, '') ~* pat);
  end loop;

  update moderation_actions set target_id = null
  where target_type = 'user' and target_id = old.id;

  -- Every place the ID sits inside the details becomes null, whatever the
  -- key, so a key added later is covered without a change here.
  update moderation_actions
  set detail = replace(detail::text, quoted, 'null')::jsonb
  where detail::text like '%' || old.id::text || '%';

  return old;
end;
$function$;

revoke execute on function public.scrub_deleted_account_from_log() from public, anon, authenticated;

drop trigger profiles_scrub_from_log on public.profiles;
create trigger profiles_scrub_from_log
  before delete on public.profiles
  for each row execute function public.scrub_deleted_account_from_log();
