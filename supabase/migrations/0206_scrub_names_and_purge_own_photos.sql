-- Two follow-ups to 0203/0205 (owner, 2026-12-28).
--
-- 1. A photo someone deletes themselves is gone for good. The next app
--    deletes the row and the file itself; v1.3.52, still on phones, goes
--    through set_photo_removed. That path now stamps removed_at older than
--    the 30-day trash, so tonight's purge-removed-content deletes the row and
--    the file, and staff cannot restore anything that old in the meantime.
--    No photo had been deleted that way yet, so there is nothing to catch up.
--
-- 2. Deleting an account also takes the person's username and display name
--    out of the free text moderators and reporters wrote: the log's reason
--    and note, and the reports' details and resolution notes. 0205 cleared
--    the ID; this makes "no longer linked to your account" hold for words
--    too. Only the free-text fields: a place or organisation that happens to
--    share the name keeps it. Names under three letters are skipped, since
--    they would match ordinary words. On 2026-12-28 no row named anyone.

create or replace function public.set_photo_removed(p_location_photo_id uuid DEFAULT NULL::uuid, p_review_photo_id uuid DEFAULT NULL::uuid, p_removed boolean DEFAULT true)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  stamp timestamptz := case when p_removed then now() else null end;
  own boolean;
begin
  if p_location_photo_id is not null then
    select (p.user_id = auth.uid()
            and not (is_moderator() and moderator_may_see_location(p.location_id))
            and not manages_location(p.location_id))
      into own
      from location_photos p where p.id = p_location_photo_id;

    if not exists (
      select 1 from location_photos p
      where p.id = p_location_photo_id
        and ((is_moderator() and moderator_may_see_location(p.location_id))
             or (not is_banned() and manages_location(p.location_id))
             or (p_removed and not is_banned() and p.user_id = auth.uid()))
    ) then
      raise exception 'Not allowed';
    end if;

    -- Past the trash: the nightly purge takes it, file and all.
    if own and p_removed then
      stamp := now() - interval '31 days';
    end if;

    -- Something already past the 30 days is waiting for the purge; putting
    -- it back would resurrect a photo its owner deleted for good.
    if not p_removed and exists (
      select 1 from location_photos p
      where p.id = p_location_photo_id and p.removed_at < now() - interval '30 days'
    ) then
      raise exception 'This photo is deleted for good';
    end if;

    update location_photos
       set removed_at = stamp, hidden_at = null
     where id = p_location_photo_id;
  end if;
  if p_review_photo_id is not null then
    if not is_moderator() or not exists (
      select 1 from review_photos rp
      join reviews r on r.id = rp.review_id
      where rp.id = p_review_photo_id and moderator_may_see_location(r.location_id)
    ) then
      raise exception 'Not allowed';
    end if;
    update review_photos
       set removed_at = stamp, hidden_at = null
     where id = p_review_photo_id;
  end if;
end;
$function$;

create or replace function public.scrub_deleted_account_from_log()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  quoted text := '"' || old.id::text || '"';
  nm text;
  pat text;
begin
  update moderation_actions set target_id = null
  where target_type = 'user' and target_id = old.id;

  -- Every place the ID sits inside the details becomes null, whatever the
  -- key, so a key added later is covered without a change here.
  update moderation_actions
  set detail = replace(detail::text, quoted, 'null')::jsonb
  where detail::text like '%' || old.id::text || '%';

  foreach nm in array array[old.username, old.display_name] loop
    continue when nm is null or length(btrim(nm)) < 3;
    -- Whole words only, case-insensitive, with the name's own characters
    -- escaped so a dot or bracket in it is not read as a pattern.
    pat := '\m' || regexp_replace(btrim(nm), '([^[:alnum:]_])', '\\\1', 'g') || '\M';

    update moderation_actions
    set detail = detail
      || case when jsonb_typeof(detail->'reason') = 'string'
              then jsonb_build_object('reason', regexp_replace(detail->>'reason', pat, '[deleted]', 'gi'))
              else '{}'::jsonb end
      || case when jsonb_typeof(detail->'note') = 'string'
              then jsonb_build_object('note', regexp_replace(detail->>'note', pat, '[deleted]', 'gi'))
              else '{}'::jsonb end
    where coalesce(detail->>'reason', '') ~* pat or coalesce(detail->>'note', '') ~* pat;

    update location_reports
    set details = regexp_replace(details, pat, '[deleted]', 'gi'),
        resolution_note = regexp_replace(resolution_note, pat, '[deleted]', 'gi')
    where coalesce(details, '') ~* pat or coalesce(resolution_note, '') ~* pat;
    update review_reports
    set details = regexp_replace(details, pat, '[deleted]', 'gi'),
        resolution_note = regexp_replace(resolution_note, pat, '[deleted]', 'gi')
    where coalesce(details, '') ~* pat or coalesce(resolution_note, '') ~* pat;
    update list_reports
    set details = regexp_replace(details, pat, '[deleted]', 'gi'),
        resolution_note = regexp_replace(resolution_note, pat, '[deleted]', 'gi')
    where coalesce(details, '') ~* pat or coalesce(resolution_note, '') ~* pat;
  end loop;

  return old;
end;
$function$;

revoke execute on function public.scrub_deleted_account_from_log() from public, anon, authenticated;
