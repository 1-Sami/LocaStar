-- Points for a report that turns out right (owner, 2026-12-28).
--
-- Until now only two outcomes paid the reporter: "Correct it"
-- (mark_report_fixed) and a place removed because it does not exist
-- (remove_location). The rule is now: Correct it, Remove and Warn all pay;
-- Dismiss does not. Every right reporter is paid, not just the first, but only
-- once per person for the same thing.
--
-- Two ways to farm it are closed here, because nothing stopped them before:
--   * reporting something you added yourself (add a wrong place, report it);
--   * a moderator being paid for a report they handle themselves.
--
-- Paying moves out of the two functions and into one trigger on the three
-- report tables, so it cannot depend on which screen, app or website, closed
-- the report: the app resolves warnings and review removals by updating the
-- report row directly. No report had been paid before this (the table held no
-- report credits), so nothing needs moving.

alter table public.contribution_credits
  drop constraint contribution_credits_kind_check,
  add constraint contribution_credits_kind_check check (kind = any (array[
    'event_added', 'review', 'first_review', 'review_with_photo', 'photo',
    'first_photo', 'report_fixed', 'report_place_gone', 'report_upheld'
  ]));

-- What was reported: a place, a photo, a review or a list. The existing
-- unique index includes earned_at, so it never stopped a second payment for
-- the same thing at a later time; this one does.
alter table public.contribution_credits add column report_target uuid;
create unique index contribution_credits_report_once
  on public.contribution_credits (user_id, report_target)
  where report_target is not null;

create or replace function public.credit_right_report()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  target uuid;
  author uuid;
  loc_id uuid;
  -- resolved_by is written by the client in the direct-update path, so the
  -- caller's own id is the one to trust; the fallback covers internal jobs.
  handler uuid := coalesce(auth.uid(), new.resolved_by);
begin
  if old.status <> 'open' or new.status <> 'actioned' or new.reporter_id is null
     or new.resolution_action is null
     or new.resolution_action not in ('fixed', 'removed', 'warned', 'hidden') then
    return new;
  end if;

  if tg_table_name = 'location_reports' then
    loc_id := new.location_id;
    if new.location_photo_id is not null then
      target := new.location_photo_id;
      select p.user_id into author from location_photos p where p.id = new.location_photo_id;
    else
      target := new.location_id;
      select l.created_by into author from locations l where l.id = new.location_id;
    end if;
  elsif tg_table_name = 'review_reports' then
    -- A review photo has no owner of its own: it is the review author's.
    select r.user_id, r.location_id into author, loc_id from reviews r where r.id = new.review_id;
    target := coalesce(new.review_photo_id, new.review_id);
  else
    select li.user_id into author from lists li where li.id = new.list_id;
    target := new.list_id;
  end if;

  if new.reporter_id = author or new.reporter_id = handler then
    return new;
  end if;

  insert into contribution_credits
    (user_id, kind, location_id, city, category_slugs, earned_at, report_target)
  select new.reporter_id,
         case when new.resolution_action = 'fixed' then 'report_fixed' else 'report_upheld' end,
         l.id, l.city,
         coalesce(array(select c.slug from location_categories lc join categories c on c.id = lc.category_id
                        where lc.location_id = l.id), '{}'),
         now(), target
  from (select 1) one
  left join locations l on l.id = loc_id
  on conflict do nothing;

  return new;
end;
$function$;

revoke execute on function public.credit_right_report() from public, anon, authenticated;

create trigger location_reports_credit_reporter
  after update of status on public.location_reports
  for each row execute function public.credit_right_report();
create trigger review_reports_credit_reporter
  after update of status on public.review_reports
  for each row execute function public.credit_right_report();
create trigger list_reports_credit_reporter
  after update of status on public.list_reports
  for each row execute function public.credit_right_report();

-- The two functions that used to pay inline. Same as 0192 without the payment;
-- the trigger above now pays when they close the reports.

create or replace function public.remove_location(p_location uuid, p_reason text, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  loc locations;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not is_moderator() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_reason not in ('does_not_exist', 'breaks_rules', 'other') then
    raise exception 'Unknown reason' using errcode = '22023';
  end if;
  if p_reason = 'other' and note is null then
    raise exception 'Write why' using errcode = '22023';
  end if;

  select * into loc from locations where id = p_location for update;
  if not found or loc.status = 'removed' then
    raise exception 'No such place' using errcode = 'P0002';
  end if;

  update locations set status = 'removed', removal_reason = p_reason where id = p_location;

  update location_reports
  set status = 'actioned', resolution_action = 'removed',
      resolution_note = mask_contact_details(p_reason || coalesce(': ' || note, '')),
      resolved_by = auth.uid(), resolved_at = now()
  where location_id = p_location and status = 'open';

  perform log_moderation_action('location_removed', 'location', p_location,
    jsonb_build_object('name', loc.name, 'reason', p_reason)
      || case when note is not null then jsonb_build_object('note', mask_contact_details(note)) else '{}'::jsonb end);
end;
$function$;

create or replace function public.mark_report_fixed(p_report uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r location_reports;
  loc locations;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not is_moderator() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into r from location_reports where id = p_report for update;
  if not found or r.status <> 'open' then
    raise exception 'No open report' using errcode = 'P0002';
  end if;
  select * into loc from locations where id = r.location_id;

  update location_reports
  set status = 'actioned', resolution_action = 'fixed',
      resolution_note = mask_contact_details(note),
      resolved_by = auth.uid(), resolved_at = now()
  where id = p_report;

  if r.reporter_id is not null then
    insert into notifications (user_id, type, payload)
    values (r.reporter_id, 'report_fixed',
            jsonb_build_object('location_id', loc.id, 'location_name', loc.name));
  end if;
end;
$function$;

-- The badge count reads the new kind too. Patched in place rather than
-- restated: the function is 150 lines and this is the only change.
do $patch$
declare
  def text := pg_get_functiondef('public.achievement_counts_v2_of'::regproc);
  old_line constant text := $x$kind in ('report_fixed', 'report_place_gone')$x$;
  new_line constant text := $x$kind in ('report_fixed', 'report_place_gone', 'report_upheld')$x$;
begin
  if position(old_line in def) = 0 then
    raise exception 'achievement_counts_v2_of no longer has the line this patches';
  end if;
  execute replace(def, old_line, new_line);
end;
$patch$;
