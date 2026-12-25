-- The redesign's actions: what the new screens call.
--
-- Only the redesigned app calls these, so they need no 'redesign' flag of
-- their own: until it ships, nothing reaches them. Notification types written
-- here and in 0193 (event_cancelled, report_fixed, appeal_answered) are not pushed either:
-- claim_pending_notification_pushes names the types it pushes, and these join
-- it at release.
--
-- Every reason a moderator types is stored with mask_contact_details() (0189):
-- the log never keeps a phone number or an email.

-- Co-host seniority -----------------------------------------------------------
-- "The person who has been co-host the longest takes over" needs to know when
-- each one said yes. Rows accepted before today fall back to when they were
-- invited, which is the best that is known. respond_to_cohost_invite starts
-- stamping it in 0193.

alter table location_shares add column if not exists cohost_since timestamptz;
update location_shares set cohost_since = created_at where cohost = 'accepted' and cohost_since is null;

-- "I'm coming" / "I can't come" ----------------------------------------------

create or replace function public.set_rsvp(event uuid, answer text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  ev locations;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if answer is not null and answer not in ('coming', 'cant') then
    raise exception 'Unknown answer' using errcode = '22023';
  end if;

  select * into ev from locations where id = event;
  if not found or ev.visibility <> 'private' or ev.kind <> 'activity' then
    raise exception 'No such event' using errcode = 'P0002';
  end if;
  if ev.cancelled_at is not null then
    raise exception 'The event is cancelled' using errcode = '22023';
  end if;
  -- The answer can change until the event starts.
  if ev.starts_at is not null and ev.starts_at <= now() then
    raise exception 'The event has started' using errcode = '22023';
  end if;

  update location_shares set rsvp = answer, rsvp_at = now()
  where location_id = event and recipient_id = auth.uid();
  if not found then
    raise exception 'You are not invited' using errcode = '42501';
  end if;
end;
$function$;

-- Remove a place or event, saying why -----------------------------------------
-- Admins and ambassadors alike; only an admin restores (restore_location).
-- "It does not exist anymore" pays everyone whose report was open on it: the
-- owner decided all of them, not just the first (2026-12-25).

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

  if p_reason = 'does_not_exist' then
    insert into contribution_credits (user_id, kind, location_id, city, category_slugs, earned_at)
    select distinct on (r.reporter_id)
           r.reporter_id, 'report_place_gone', loc.id, loc.city,
           coalesce(array(select c.slug from location_categories lc join categories c on c.id = lc.category_id
                          where lc.location_id = loc.id), '{}'),
           now()
    from location_reports r
    where r.location_id = loc.id and r.status = 'open' and r.reporter_id is not null
    on conflict do nothing;
  end if;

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

create or replace function public.restore_location(p_location uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  loc locations;
begin
  if not is_admin() then
    raise exception 'Only an admin can restore' using errcode = '42501';
  end if;
  select * into loc from locations where id = p_location for update;
  if not found or loc.status <> 'removed' then
    raise exception 'Nothing to restore' using errcode = 'P0002';
  end if;

  -- An event that ended while it was removed comes back as ended.
  update locations
  set status = case when kind = 'activity' and expires_at is not null and expires_at < now()
                    then 'past'::location_status else 'active'::location_status end,
      removal_reason = null
  where id = p_location;

  perform log_moderation_action('location_restored', 'location', p_location,
    jsonb_build_object('name', loc.name));
end;
$function$;

-- Lists -----------------------------------------------------------------------

create or replace function public.remove_list(p_list uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  l lists;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not is_moderator() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into l from lists where id = p_list for update;
  if not found or l.removed_at is not null then
    raise exception 'No such list' using errcode = 'P0002';
  end if;

  update lists set removed_at = now() where id = p_list;

  update list_reports
  set status = 'actioned', resolution_action = 'removed',
      resolution_note = mask_contact_details(note),
      resolved_by = auth.uid(), resolved_at = now()
  where list_id = p_list and status = 'open';

  perform log_moderation_action('list_removed', 'list', p_list,
    jsonb_build_object('name', l.name, 'owner_id', l.user_id)
      || case when note is not null then jsonb_build_object('note', mask_contact_details(note)) else '{}'::jsonb end);
end;
$function$;

create or replace function public.restore_list(p_list uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  l lists;
begin
  if not is_admin() then
    raise exception 'Only an admin can restore' using errcode = '42501';
  end if;
  select * into l from lists where id = p_list for update;
  if not found or l.removed_at is null then
    raise exception 'Nothing to restore' using errcode = 'P0002';
  end if;
  update lists set removed_at = null where id = p_list;
  perform log_moderation_action('list_restored', 'list', p_list, jsonb_build_object('name', l.name));
end;
$function$;

-- "Fixed" --------------------------------------------------------------------
-- A report about wrong information, corrected by whoever handles it. The
-- reporter is told and gets the points ("Report a mistake that gets fixed").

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
    insert into contribution_credits (user_id, kind, location_id, city, category_slugs, earned_at)
    values (r.reporter_id, 'report_fixed', loc.id, loc.city,
            coalesce(array(select c.slug from location_categories lc join categories c on c.id = lc.category_id
                           where lc.location_id = loc.id), '{}'),
            now())
    on conflict do nothing;

    insert into notifications (user_id, type, payload)
    values (r.reporter_id, 'report_fixed',
            jsonb_build_object('location_id', loc.id, 'location_name', loc.name));
  end if;
end;
$function$;

-- Appeals ---------------------------------------------------------------------

create or replace function public.submit_ban_appeal(p_message text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  b user_bans;
  msg text := btrim(coalesce(p_message, ''));
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if length(msg) = 0 or length(msg) > 1000 then
    raise exception 'Write why it is wrong' using errcode = '22023';
  end if;

  select * into b from user_bans
  where user_id = auth.uid() and status = 'active'
    and (expires_at is null or expires_at > now())
  order by created_at desc limit 1;
  if not found then
    raise exception 'Your account is not restricted' using errcode = 'P0002';
  end if;

  insert into ban_appeals (ban_id, user_id, message) values (b.id, auth.uid(), msg)
  returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'You have already appealed' using errcode = '23505';
end;
$function$;

create or replace function public.answer_ban_appeal(p_appeal uuid, p_accept boolean, p_answer text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  a ban_appeals;
  -- Not "answer": ban_appeals has a column of that name, and the column would
  -- win inside the UPDATE below (the 0077 trap).
  v_answer text := nullif(btrim(coalesce(p_answer, '')), '');
begin
  if not is_admin() then
    raise exception 'Only an admin can answer an appeal' using errcode = '42501';
  end if;
  select * into a from ban_appeals where id = p_appeal for update;
  if not found or a.status <> 'pending' then
    raise exception 'No open appeal' using errcode = 'P0002';
  end if;

  update ban_appeals
  set status = case when p_accept then 'accepted' else 'rejected' end,
      answer = mask_contact_details(v_answer), answered_by = auth.uid(), answered_at = now()
  where id = p_appeal;

  if p_accept then
    update user_bans
    set status = 'lifted', reviewed_by = auth.uid(), reviewed_at = now(),
        review_note = mask_contact_details(coalesce(v_answer, 'Appeal accepted'))
    where id = a.ban_id and status in ('pending', 'active');
  end if;

  insert into notifications (user_id, type, payload)
  values (a.user_id, 'appeal_answered',
          jsonb_build_object('accepted', p_accept, 'answer', mask_contact_details(v_answer)));
end;
$function$;

-- Feedback hand-off -------------------------------------------------------------
-- An admin sends feedback to one ambassador or to all of them. Whoever takes it
-- has 24 hours; after that any ambassador can take it again. They can give it
-- back, or send it to an admin with a note.

create policy "ambassadors read the shared pool" on feedback
  for select using ((select is_moderator()) and audience = 'ambassadors');

create or replace function public.route_feedback(p_feedback uuid, p_person uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_person is not null and not exists (
    select 1 from profiles where id = p_person and role in ('superuser', 'admin')
  ) then
    raise exception 'Choose an ambassador' using errcode = '22023';
  end if;

  update feedback
  set audience = case when p_person is null then 'ambassadors' else 'person' end,
      assigned_to = p_person,
      assigned_at = case when p_person is null then null else now() end,
      returned_note = null, returned_at = null
  where id = p_feedback and done_at is null;
  if not found then
    raise exception 'No open feedback' using errcode = 'P0002';
  end if;
end;
$function$;

create or replace function public.take_feedback(p_feedback uuid)
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_moderator() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update feedback
  set assigned_to = auth.uid(), assigned_at = now()
  where id = p_feedback and done_at is null and audience = 'ambassadors'
    and (assigned_to is null or assigned_at < now() - interval '24 hours' or assigned_to = auth.uid());
  if not found then
    raise exception 'Someone else has it' using errcode = '55006';
  end if;
  return now() + interval '24 hours';
end;
$function$;

create or replace function public.give_back_feedback(p_feedback uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update feedback
  set audience = 'ambassadors', assigned_to = null, assigned_at = null
  where id = p_feedback and assigned_to = auth.uid() and done_at is null;
  if not found then
    raise exception 'You do not have it' using errcode = '42501';
  end if;
end;
$function$;

create or replace function public.send_feedback_to_admin(p_feedback uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if note is null then
    raise exception 'Write what the admin needs to know' using errcode = '22023';
  end if;
  update feedback
  set audience = 'admin', assigned_to = null, assigned_at = null,
      returned_note = mask_contact_details(left(note, 1000)), returned_at = now()
  where id = p_feedback and assigned_to = auth.uid() and done_at is null;
  if not found then
    raise exception 'You do not have it' using errcode = '42501';
  end if;
end;
$function$;

-- Top 10 in a town --------------------------------------------------------------
-- A place needs at least two reviews; rating and number of reviews both count
-- (a Bayesian average, pulled toward the town's mean by five imaginary
-- reviews). Fewer than five places qualifying returns nothing, and Home hides
-- the section.

create or replace function public.top_places_in_town(p_city text, p_limit integer default 10)
returns table (id uuid, name text, avg_rating numeric, review_count integer, score numeric)
language sql
stable
set search_path to 'public'
as $$
  with candidates as (
    select l.id, l.name, l.avg_rating::numeric as avg_rating, l.review_count
    from locations l
    where l.kind = 'place' and l.status = 'active' and l.visibility = 'public'
      and lower(btrim(l.city)) = lower(btrim(p_city))
      and l.review_count >= 2 and l.avg_rating is not null
  ),
  town as (select avg(avg_rating) as mean, count(*) as n from candidates)
  select c.id, c.name, c.avg_rating, c.review_count,
         round((c.review_count * c.avg_rating + 5 * t.mean) / (c.review_count + 5), 4) as score
  from candidates c, town t
  where t.n >= 5
  order by score desc, c.review_count desc, c.name
  limit least(greatest(coalesce(p_limit, 10), 1), 10);
$$;

-- Who may call what -------------------------------------------------------------
-- New functions are executable by anon and authenticated by default; 'revoke
-- from public' alone leaves those two. Each function checks the caller itself,
-- so these revokes keep anon out of everything but Top 10.

revoke execute on function public.set_rsvp(uuid, text) from public, anon;
revoke execute on function public.remove_location(uuid, text, text) from public, anon;
revoke execute on function public.restore_location(uuid) from public, anon;
revoke execute on function public.remove_list(uuid, text) from public, anon;
revoke execute on function public.restore_list(uuid) from public, anon;
revoke execute on function public.mark_report_fixed(uuid, text) from public, anon;
revoke execute on function public.submit_ban_appeal(text) from public, anon;
revoke execute on function public.answer_ban_appeal(uuid, boolean, text) from public, anon;
revoke execute on function public.route_feedback(uuid, uuid) from public, anon;
revoke execute on function public.take_feedback(uuid) from public, anon;
revoke execute on function public.give_back_feedback(uuid) from public, anon;
revoke execute on function public.send_feedback_to_admin(uuid, text) from public, anon;

grant execute on function public.set_rsvp(uuid, text) to authenticated;
grant execute on function public.remove_location(uuid, text, text) to authenticated;
grant execute on function public.restore_location(uuid) to authenticated;
grant execute on function public.remove_list(uuid, text) to authenticated;
grant execute on function public.restore_list(uuid) to authenticated;
grant execute on function public.mark_report_fixed(uuid, text) to authenticated;
grant execute on function public.submit_ban_appeal(text) to authenticated;
grant execute on function public.answer_ban_appeal(uuid, boolean, text) to authenticated;
grant execute on function public.route_feedback(uuid, uuid) to authenticated;
grant execute on function public.take_feedback(uuid) to authenticated;
grant execute on function public.give_back_feedback(uuid) to authenticated;
grant execute on function public.send_feedback_to_admin(uuid, text) to authenticated;
grant execute on function public.top_places_in_town(text, integer) to anon, authenticated;
