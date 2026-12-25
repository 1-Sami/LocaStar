-- The redesign's last database changes, applied ahead of the release and held
-- behind the 'redesign' flag (redesign_live(), 0190) so that releasing is one
-- UPDATE of app_flags plus deploying the push sender — not a migration written
-- under pressure on the day. Everything here is either gated on the flag or
-- changes nothing until the new app writes something the old one never did.
--
-- 1. Split notification switches. The redesign has four where there was one
--    `shares`: places_shared, lists_shared, event_invitations and
--    friend_requests. Each falls back to `shares`, then to on, so nobody's
--    choice changes until the new Settings screen writes the split keys.
-- 2. Pushes for the eight new notification kinds, once the flag is on, and a
--    `private` mark on share pushes so an invitation can say "invited you".
-- 3. Whoever added a place may edit it for 48 hours (owner, 2026-12-25);
--    events, private or public, stay editable by their host.
-- 4. An ambassador's ban suggestion restricts nobody until an admin says yes,
--    and the ambassador demotion fires on that yes rather than on the
--    suggestion.
-- 5. Cancelled events leave search (cancel_event keeps them 'active' so the
--    page can still say what happened).

-- 1 -------------------------------------------------------------------------------

create or replace function public.notify_pref(prefs jsonb, pref_key text)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
  select coalesce((prefs ->> pref_key)::boolean, (prefs ->> 'shares')::boolean, true);
$function$;

create or replace function public.notify_on_location_share()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  recipient_prefs jsonb;
  sender_name text;
  loc_name text;
  loc_publish timestamptz;
  loc_private boolean;
begin
  select name, publish_at, visibility = 'private' into loc_name, loc_publish, loc_private
  from locations where id = new.location_id;

  if loc_publish is not null and loc_publish > now() then
    return new;
  end if;

  select notification_preferences into recipient_prefs from profiles where id = new.recipient_id;
  -- A share of a private event is an invitation, and has its own switch.
  if notify_pref(recipient_prefs, case when loc_private then 'event_invitations' else 'places_shared' end) then
    select coalesce(username, display_name, 'Someone') into sender_name from profiles where id = new.sender_id;
    insert into notifications (user_id, type, payload)
    values (
      new.recipient_id,
      'share',
      jsonb_build_object(
        'location_id', new.location_id,
        'location_name', loc_name,
        'sender_name', sender_name,
        'note', new.note
      )
    );
  end if;

  update location_shares set notified_at = now() where id = new.id;
  return new;
end;
$function$;

create or replace function public.release_held_invitations()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  released integer;
begin
  with due as (
    update location_shares ls
    set notified_at = now()
    from locations l
    where l.id = ls.location_id
      and ls.notified_at is null
      and l.status = 'active'
      and (l.publish_at is null or l.publish_at <= now())
    returning ls.recipient_id, ls.sender_id, ls.location_id, ls.note, l.name, l.visibility
  ),
  written as (
    insert into notifications (user_id, type, payload)
    select d.recipient_id, 'share', jsonb_build_object(
      'location_id', d.location_id,
      'location_name', d.name,
      'sender_name', coalesce(p.username, p.display_name, 'Someone'),
      'note', d.note
    )
    from due d
    join profiles r on r.id = d.recipient_id
    left join profiles p on p.id = d.sender_id
    where notify_pref(r.notification_preferences,
                      case when d.visibility = 'private' then 'event_invitations' else 'places_shared' end)
    returning 1
  )
  select count(*) into released from written;
  return released;
end;
$function$;

create or replace function public.notify_on_list_share()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  recipient_prefs jsonb;
  sender_name text;
  list_name text;
begin
  select notification_preferences into recipient_prefs from profiles where id = new.recipient_id;

  if notify_pref(recipient_prefs, 'lists_shared') then
    select coalesce(username, display_name, 'Someone') into sender_name from profiles where id = new.sender_id;
    select name into list_name from lists where id = new.list_id;

    insert into notifications (user_id, type, payload)
    values (
      new.recipient_id,
      'list_share',
      jsonb_build_object(
        'list_id', new.list_id,
        'list_name', list_name,
        'sender_name', sender_name
      )
    );
  end if;

  return new;
end;
$function$;

create or replace function public.notify_on_friend_request()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  recipient_prefs jsonb;
  requester_name text;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  select notification_preferences into recipient_prefs from profiles where id = new.recipient_id;
  if not notify_pref(recipient_prefs, 'friend_requests') then
    return new;
  end if;

  select coalesce(username, display_name, 'Someone') into requester_name
  from profiles where id = new.requester_id;

  insert into notifications (user_id, type, payload)
  values (
    new.recipient_id,
    'friend_request',
    jsonb_build_object('friendship_id', new.id, 'sender_name', requester_name)
  );

  return new;
end;
$function$;

create or replace function public.notify_on_friend_accept()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  requester_prefs jsonb;
  accepter_name text;
begin
  if new.status <> 'accepted' or old.status = 'accepted' then
    return new;
  end if;

  select notification_preferences into requester_prefs from profiles where id = new.requester_id;
  if not notify_pref(requester_prefs, 'friend_requests') then
    return new;
  end if;

  select coalesce(username, display_name, 'Someone') into accepter_name
  from profiles where id = new.recipient_id;

  insert into notifications (user_id, type, payload)
  values (
    new.requester_id,
    'friend_accepted',
    jsonb_build_object('friendship_id', new.id, 'sender_name', accepter_name)
  );

  return new;
end;
$function$;

-- 2 -------------------------------------------------------------------------------

create or replace function public.claim_pending_notification_pushes()
returns table(push_token text, platform text, type text, payload jsonb, locale text)
language sql
security definer
set search_path to 'public'
as $function$
  with claimed as (
    update notifications
    set pushed_at = now()
    where pushed_at is null
      and (type in ('friend_request', 'friend_accepted', 'share', 'list_share', 'role_granted', 'role_invite', 'cohost_invite')
           or (redesign_live() and type in ('event_cancelled', 'event_changed', 'event_handed_over', 'list_lost',
                                           'report_fixed', 'claim_answered', 'appeal_answered', 'ban_suggestion_answered')))
      and read_at is null
    returning id, user_id, type, payload
  )
  -- `private` lets the sender word a share of a private event as an invitation.
  select dt.token, dt.platform, c.type,
         c.payload || case when l.id is not null then jsonb_build_object('private', l.visibility = 'private') else '{}'::jsonb end,
         coalesce(p.locale, 'en')
  from claimed c
  join profiles p on p.id = c.user_id
  join device_tokens dt on dt.user_id = c.user_id
  left join locations l on c.type = 'share' and l.id = (c.payload ->> 'location_id')::uuid;
$function$;

-- 3 -------------------------------------------------------------------------------
-- restrict_creator_location_update is long and otherwise unchanged; the one
-- condition is added to its creator branch in place, and the block refuses to
-- run if that branch is not where 0189 left it.

do $migration$
declare
  def text := pg_get_functiondef('public.restrict_creator_location_update()'::regprocedure);
  old_branch constant text := E'  if old.created_by = auth.uid()\n     and not is_banned() then';
  new_branch constant text := E'  if old.created_by = auth.uid()\n     and not is_banned()\n'
    || E'     -- 48 hours for whoever added a place (redesign); events keep their host.\n'
    || E'     and (not redesign_live() or old.kind <> ''place'' or old.created_at > now() - interval ''48 hours'') then';
begin
  if position(old_branch in def) = 0 then
    raise exception 'restrict_creator_location_update: creator branch not found';
  end if;
  execute replace(def, old_branch, new_branch);
end;
$migration$;

-- 4 -------------------------------------------------------------------------------

create or replace function public.is_banned(target uuid default auth.uid())
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from user_bans
    where user_id = target
      -- A suggestion restricts nobody once the redesign is live: only an
      -- admin's yes does.
      and (status = 'active' or (status = 'pending' and not redesign_live()))
      and (expires_at is null or expires_at > now())
  )
  and coalesce(
    (
      coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
        ''
      ) not in ('anon', 'authenticated')
      or target = auth.uid()
      or is_moderator()
    ),
    false
  );
$function$;

create or replace function public.is_user_banned(target uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from user_bans b
    where b.user_id = target
      and (b.status = 'active' or (b.status = 'pending' and not redesign_live()))
      and (b.expires_at is null or b.expires_at > now())
  );
$function$;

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
  if redesign_live() then
    -- A suggestion demotes nobody; the admin's yes does, including the yes
    -- that turns a suggestion into a ban.
    if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then
      return new;
    end if;
  elsif tg_op = 'UPDATE' and old.status in ('pending', 'active') then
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

-- 5 -------------------------------------------------------------------------------

do $migration$
declare
  def text := pg_get_functiondef(
    'public.nearby_locations(double precision, double precision, integer, text[], text, text, text, text, integer, text, integer)'::regprocedure);
  old_where constant text := E'    where l.status = ''active''\n';
  new_where constant text := E'    where l.status = ''active''\n      and l.cancelled_at is null\n';
begin
  if position(old_where in def) = 0 then
    raise exception 'nearby_locations: status filter not found';
  end if;
  execute replace(def, old_where, new_where);
end;
$migration$;

-- Grants: unchanged signatures keep their grants; the one new function is a
-- pure helper with nothing to leak.
