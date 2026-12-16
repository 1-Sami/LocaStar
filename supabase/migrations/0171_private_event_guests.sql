-- Private events get a guest list, and invitations that wait for the publish date.
--
-- Agreed with the owner on 2026-12-16, when a private event got its own page
-- (no reviews, no rating, no lists — a "Guests" section instead). Three
-- database changes carry it:
--
-- 1. An invitation sent before the publish date waits for it. Until now the
--    share trigger wrote the notification the moment the host invited
--    someone, so the guest was pushed "Shared <event> with you" at once — but
--    RLS hides the event until publish_at, so tapping it said "not found",
--    and when the date came nothing said it was ready. Proven with a
--    rolling-back probe on the owner's test event. Now the notification is
--    written when the event is visible to the guest: immediately if it
--    already is, otherwise by release_held_invitations() every five minutes.
--    location_shares.notified_at records which is which; the host's guest
--    list shows held ones as "goes out on <date>".
--
-- 2. One invitation per person per private event. Inviting someone twice
--    sent two notifications. A public place can still be shared with the same
--    friend again — that is a recommendation, and a new note is a new message.
--
-- 3. guests_see_guest_list: the host's switch, off by default, for whether
--    the people invited can see each other's usernames. event_guests() is the
--    one place that answers "who is invited", and it applies that switch and
--    every block between guests, so no screen has to.
--
-- Leaving an event and the host removing someone were already allowed — a
-- share's sender or recipient may delete it — and access ends with the row,
-- because the read policy asks location_shares. What was missing is that the
-- invitation's notification outlived it; a delete now takes it along.

alter table public.location_shares add column if not exists notified_at timestamptz;
-- Every invitation that exists today was notified when it was made.
update public.location_shares set notified_at = created_at where notified_at is null;

alter table public.locations add column if not exists guests_see_guest_list boolean not null default false;

create index if not exists location_shares_location_idx on public.location_shares (location_id);

/* Inviting the same person to the same private event again does nothing. */
create or replace function public.skip_duplicate_private_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from locations l where l.id = new.location_id and l.visibility = 'private')
     and exists (
       select 1 from location_shares ls
       where ls.location_id = new.location_id and ls.recipient_id = new.recipient_id
     ) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists location_shares_skip_duplicate on public.location_shares;
create trigger location_shares_skip_duplicate
before insert on public.location_shares
for each row execute function public.skip_duplicate_private_invite();

/*
 * The invitation's notification, written only once the guest can open it.
 * Same payload and the same "shares" preference check as before (0052); the
 * only change is when.
 */
create or replace function public.notify_on_location_share()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recipient_prefs jsonb;
  sender_name text;
  loc_name text;
  loc_publish timestamptz;
begin
  select name, publish_at into loc_name, loc_publish from locations where id = new.location_id;

  -- Not visible to the guest yet: hold it. release_held_invitations() sends
  -- it once the publish date has passed.
  if loc_publish is not null and loc_publish > now() then
    return new;
  end if;

  select notification_preferences into recipient_prefs from profiles where id = new.recipient_id;
  if (recipient_prefs ->> 'shares')::boolean is not false then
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
$$;

/* Every five minutes: the invitations whose event has just become visible. */
create or replace function public.release_held_invitations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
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
    returning ls.recipient_id, ls.sender_id, ls.location_id, ls.note, l.name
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
    where (r.notification_preferences ->> 'shares')::boolean is not false
    returning 1
  )
  select count(*) into released from written;
  return released;
end;
$$;
revoke execute on function public.release_held_invitations() from public, anon, authenticated;

select cron.schedule('release-held-invitations', '*/5 * * * *', 'select public.release_held_invitations()');

/*
 * An invitation that is withdrawn — the host removes the guest, or the guest
 * leaves — takes its notification with it. Otherwise the guest keeps a
 * notification for an event they can no longer open.
 */
create or replace function public.clear_share_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from locations l where l.id = old.location_id and l.visibility = 'private') then
    delete from notifications
    where user_id = old.recipient_id
      and type = 'share'
      and payload->>'location_id' = old.location_id::text;
  end if;
  return old;
end;
$$;

drop trigger if exists location_shares_clear_notification on public.location_shares;
create trigger location_shares_clear_notification
after delete on public.location_shares
for each row execute function public.clear_share_notification();

/*
 * Who is invited to a private event, as the caller may see it.
 *
 * The host (the creator) gets everyone: username, the invitation's id (to
 * remove it) and whether it is still waiting for the publish date. A guest
 * gets the host, the count, and — only if the host has switched it on — the
 * other guests' usernames, leaving out anyone either of them has blocked.
 * Anyone else, a moderator included, gets nothing: this is not the report
 * queue (0167).
 */
create or replace function public.event_guests(event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ev locations;
  me uuid := auth.uid();
  is_host boolean;
  is_guest boolean;
begin
  select * into ev from locations where id = event;
  if not found or ev.visibility <> 'private' or me is null then
    return null;
  end if;

  is_host := ev.created_by = me;
  is_guest := exists (select 1 from location_shares where location_id = event and recipient_id = me);
  if not is_host and not is_guest then
    return null;
  end if;
  -- A guest cannot see the event before its publish date, so nor its list.
  if not is_host and ev.publish_at > now() then
    return null;
  end if;

  return jsonb_build_object(
    'isHost', is_host,
    'guestsSeeList', ev.guests_see_guest_list,
    'publishAt', ev.publish_at,
    'host', (
      select jsonb_build_object('username', coalesce(p.username, p.display_name))
      from profiles p where p.id = ev.created_by
    ),
    'count', (select count(*) from location_shares where location_id = event),
    'guests', case
      when is_host then coalesce((
        select jsonb_agg(jsonb_build_object(
          'shareId', ls.id,
          'userId', ls.recipient_id,
          'username', coalesce(p.username, p.display_name),
          'held', ls.notified_at is null,
          'invitedAt', ls.created_at
        ) order by coalesce(p.username, p.display_name))
        from location_shares ls join profiles p on p.id = ls.recipient_id
        where ls.location_id = event
      ), '[]'::jsonb)
      when ev.guests_see_guest_list then coalesce((
        select jsonb_agg(jsonb_build_object(
          'userId', ls.recipient_id,
          'username', coalesce(p.username, p.display_name)
        ) order by coalesce(p.username, p.display_name))
        from location_shares ls join profiles p on p.id = ls.recipient_id
        where ls.location_id = event
          and not exists (
            select 1 from user_blocks b
            where (b.blocker_id = me and b.blocked_id = ls.recipient_id)
               or (b.blocker_id = ls.recipient_id and b.blocked_id = me)
          )
      ), '[]'::jsonb)
      else null
    end
  );
end;
$$;

/* The host's switch. Only the creator of a private event may flip it. */
create or replace function public.set_guest_list_visible(event uuid, visible boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update locations
  set guests_see_guest_list = visible
  where id = event and created_by = auth.uid() and visibility = 'private';
  if not found then
    raise exception 'Only the host of a private event can change this';
  end if;
end;
$$;

revoke execute on function public.event_guests(uuid) from public, anon;
revoke execute on function public.set_guest_list_visible(uuid, boolean) from public, anon;
grant execute on function public.event_guests(uuid) to authenticated;
grant execute on function public.set_guest_list_visible(uuid, boolean) to authenticated;
revoke execute on function public.skip_duplicate_private_invite() from public, anon, authenticated;
revoke execute on function public.clear_share_notification() from public, anon, authenticated;
