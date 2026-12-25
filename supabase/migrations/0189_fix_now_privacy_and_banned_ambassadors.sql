-- Three fixes the redesign review listed as "fix now", before any new design.
--
-- 1. The moderation log never keeps a phone number or an email address.
--    log_location_edited (0142) stored every changed column as from → to, so a
--    place's phone number landed in the log in full. The log is kept for two
--    years and read by every admin; a number someone typed by mistake would
--    outlive its correction there. Phone and email are now recorded as "•••"
--    (or null when the field was empty), so the log still says the number was
--    added, changed or removed — the screens show "phone: — → •••" with no
--    change to the app or the website. The four rows already written are
--    scrubbed the same way.
--
-- 2. What a claimant writes is deleted once the claim is answered. Until now
--    the notes stayed on the row for good, and the admin's reason was appended
--    to the same column (resolveBusinessClaim). The reason now moves to the
--    moderation log as a 'claim_resolved' entry, with emails and phone numbers
--    masked, and the column is cleared. The one old rejected claim still
--    holding notes is cleared here.
--
-- 3. A banned ambassador stops being an ambassador at once. Their role stayed
--    'superuser', so Admin still opened for them, and is_moderator() let them
--    past restrict_banned_profile_edit. Only an admin can ban an ambassador
--    (the "superusers issue pending bans" policy refuses a moderator target),
--    so any ban row on a superuser comes from an admin: the role drops to
--    'user', feedback they had taken opens for the others, and log_role_change
--    records it. After the ban they stay an ordinary user; an admin can invite
--    them again.

-- 1 ------------------------------------------------------------------------

create or replace function public.mask_contact_details(p_text text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  -- Emails, then anything that looks like a phone number (seven or more digits,
  -- spaces and dashes allowed between them).
  select regexp_replace(
    regexp_replace(p_text, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '•••', 'g'),
    '\+?[0-9][0-9 -]{5,}[0-9]', '•••', 'g'
  );
$$;

create or replace function public.log_location_edited()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  ignored constant text[] := array[
    'id', 'geom', 'search_text', 'avg_rating', 'review_count', 'status', 'removed_at', 'kommun_code'
  ];
  -- Recorded as changed, never with the value: see 0189.
  masked constant text[] := array['phone', 'email'];
  before_row jsonb := to_jsonb(old);
  after_row jsonb := to_jsonb(new);
  changes jsonb := '{}'::jsonb;
  col text;
begin
  if coalesce(current_setting('locastar.rating_refresh', true), 'off') = 'on'
     or coalesce(current_setting('locastar.account_delete', true), 'off') = 'on'
     or auth.uid() is null
     or (auth.uid() = old.created_by
         and not (old.organisation_id is not null and org_may_manage(old.organisation_id)))
     or (old.visibility = 'private' and is_event_cohost(old.id)) then
    return new;
  end if;

  for col in select key from jsonb_each(after_row) loop
    if not (col = any (ignored)) and before_row -> col is distinct from after_row -> col then
      if col = any (masked) then
        changes := changes || jsonb_build_object(col, jsonb_build_object(
          'from', case when coalesce(before_row ->> col, '') = '' then null else '•••' end,
          'to',   case when coalesce(after_row  ->> col, '') = '' then null else '•••' end
        ));
      else
        changes := changes || jsonb_build_object(
          col, jsonb_build_object('from', before_row -> col, 'to', after_row -> col)
        );
      end if;
    end if;
  end loop;

  if changes = '{}'::jsonb then
    return new;
  end if;

  perform log_moderation_action(
    'location_edited', 'location', new.id,
    jsonb_build_object('name', new.name, 'changes', changes)
  );
  return new;
end;
$function$;

update moderation_actions a
set detail = jsonb_set(a.detail, '{changes}', (
  select jsonb_object_agg(
    e.key,
    case when e.key in ('phone', 'email') then jsonb_build_object(
      'from', case when coalesce(e.value ->> 'from', '') = '' then null else '•••' end,
      'to',   case when coalesce(e.value ->> 'to', '')   = '' then null else '•••' end
    ) else e.value end
  )
  from jsonb_each(a.detail -> 'changes') e
))
where a.action = 'location_edited'
  and (a.detail -> 'changes' ? 'phone' or a.detail -> 'changes' ? 'email');

-- 2 ------------------------------------------------------------------------

create or replace function public.clear_answered_claim_notes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  decision text;
begin
  if old.status <> 'pending' or new.status = 'pending' then
    return new;
  end if;

  -- resolveBusinessClaim appends "[approved] why" to whatever the claimant
  -- wrote, so the admin's reason is what was added after the old text.
  decision := case
    when old.verification_notes is not null
         and left(coalesce(new.verification_notes, ''), length(old.verification_notes)) = old.verification_notes
      then substr(new.verification_notes, length(old.verification_notes) + 1)
    else new.verification_notes
  end;
  decision := nullif(btrim(regexp_replace(coalesce(decision, ''), '^\s*\[(approved|rejected)\]\s*', '')), '');

  perform log_moderation_action(
    'claim_resolved', 'location', new.location_id,
    jsonb_build_object('claim_id', new.id, 'status', new.status, 'claimant_id', new.user_id)
      || case when decision is not null
           then jsonb_build_object('note', mask_contact_details(decision))
           else '{}'::jsonb end
  );

  new.verification_notes := null;
  return new;
end;
$function$;

create trigger business_claims_clear_notes
  before update on public.business_claims
  for each row execute function public.clear_answered_claim_notes();

update business_claims set verification_notes = null
where status <> 'pending' and verification_notes is not null;

-- 3 ------------------------------------------------------------------------

create or replace function public.demote_banned_ambassador()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.status not in ('pending', 'active')
     or (new.expires_at is not null and new.expires_at <= now()) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status in ('pending', 'active') then
    return new;
  end if;

  update profiles set role = 'user'
  where id = new.user_id and role = 'superuser';

  if found then
    update feedback set assigned_to = null where assigned_to = new.user_id and done_at is null;
  end if;
  return new;
end;
$function$;

create trigger user_bans_demote_ambassador
  after insert or update of status on public.user_bans
  for each row execute function public.demote_banned_ambassador();

-- None of these are callable from the API: they run as triggers, and
-- mask_contact_details is a helper. 'revoke from public' alone is not enough
-- for anon/authenticated, which keep EXECUTE on new functions.
revoke execute on function public.mask_contact_details(text) from public, anon, authenticated;
revoke execute on function public.clear_answered_claim_notes() from public, anon, authenticated;
revoke execute on function public.demote_banned_ambassador() from public, anon, authenticated;
