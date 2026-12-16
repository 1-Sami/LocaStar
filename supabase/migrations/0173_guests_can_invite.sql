-- "Guests can invite others": the host's second switch on a private event.
--
-- Step 2 of the private-events plan agreed with the owner on 2026-12-16. Off
-- by default. When the host turns it on, anyone already invited may invite
-- more people — so a group that knows each other can fill the list without
-- routing every name through the host.
--
-- What a guest may NOT do, even with the switch on:
--   * invite before the publish date — they cannot see the event yet either,
--     and their invitation would otherwise jump the host's own held ones;
--   * invite the host (who would then show up as a guest of their own event);
--   * invite someone the host has blocked, or who has blocked the host. The
--     host never chose that person, and the guest cannot see the block.
--
-- The host can now remove anyone from their event. Until now only a share's
-- sender or recipient could delete it, which was enough while the host sent
-- every invitation; a guest's invitee would have been beyond the host's reach.
--
-- Turning the switch off later stops new invitations only. People a guest
-- already invited stay, and the host removes them one by one if they want.

alter table public.locations add column if not exists guests_can_invite boolean not null default false;

/*
 * The guest branch of "may the caller invite this person here". Kept apart
 * from the policy's existing public/creator test, which reads locations under
 * the caller's own RLS and should go on doing so.
 */
create or replace function public.guest_may_invite(loc uuid, recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from locations l
    where l.id = loc
      and l.visibility = 'private'
      and l.guests_can_invite
      and l.status = 'active'
      and (l.publish_at is null or l.publish_at <= now())
      and recipient <> l.created_by
      and exists (
        select 1 from location_shares s
        where s.location_id = l.id and s.recipient_id = auth.uid()
      )
      and not exists (
        select 1 from user_blocks b
        where (b.blocker_id = l.created_by and b.blocked_id = recipient)
           or (b.blocker_id = recipient and b.blocked_id = l.created_by)
      )
  );
$$;
revoke execute on function public.guest_may_invite(uuid, uuid) from public, anon;
grant execute on function public.guest_may_invite(uuid, uuid) to authenticated;

drop policy if exists "users send shares as themselves" on public.location_shares;
create policy "users send shares as themselves"
on public.location_shares
for insert
to authenticated
with check (
  auth.uid() = sender_id
  and not is_banned()
  and not is_blocked_from(recipient_id)
  and (
    exists (
      select 1 from locations l
      where l.id = location_shares.location_id
        and (l.visibility = 'public' or l.created_by = auth.uid())
    )
    or guest_may_invite(location_id, recipient_id)
  )
);

-- Permissive, so it ORs with "sender or recipient remove a share": the host
-- gains removal of every guest; nobody loses anything.
drop policy if exists "host removes guests" on public.location_shares;
create policy "host removes guests"
on public.location_shares
for delete
to authenticated
using (
  exists (
    select 1 from locations l
    where l.id = location_shares.location_id
      and l.visibility = 'private'
      and l.created_by = (select auth.uid())
  )
);

/*
 * event_guests() as in 0171, plus:
 *   guestsCanInvite — the switch, for both views;
 *   invitedBy       — host view: per guest, who invited them when it was not
 *                     the host; guest view: who invited the caller.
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
  my_inviter text;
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

  if not is_host then
    select coalesce(p.username, p.display_name) into my_inviter
    from location_shares ls join profiles p on p.id = ls.sender_id
    where ls.location_id = event and ls.recipient_id = me
    order by ls.created_at
    limit 1;
  end if;

  return jsonb_build_object(
    'isHost', is_host,
    'guestsSeeList', ev.guests_see_guest_list,
    'guestsCanInvite', ev.guests_can_invite,
    'publishAt', ev.publish_at,
    'host', (
      select jsonb_build_object('username', coalesce(p.username, p.display_name))
      from profiles p where p.id = ev.created_by
    ),
    'invitedBy', my_inviter,
    'count', (select count(*) from location_shares where location_id = event),
    'guests', case
      when is_host then coalesce((
        select jsonb_agg(jsonb_build_object(
          'shareId', ls.id,
          'userId', ls.recipient_id,
          'username', coalesce(p.username, p.display_name),
          'held', ls.notified_at is null,
          'invitedAt', ls.created_at,
          'invitedBy', case when ls.sender_id <> ev.created_by
                            then coalesce(s.username, s.display_name) end
        ) order by coalesce(p.username, p.display_name))
        from location_shares ls
        join profiles p on p.id = ls.recipient_id
        left join profiles s on s.id = ls.sender_id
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

/* The host's second switch. Only the creator of a private event may flip it. */
create or replace function public.set_guests_can_invite(event uuid, allowed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update locations
  set guests_can_invite = allowed
  where id = event and created_by = auth.uid() and visibility = 'private';
  if not found then
    raise exception 'Only the host of a private event can change this';
  end if;
end;
$$;
revoke execute on function public.set_guests_can_invite(uuid, boolean) from public, anon;
grant execute on function public.set_guests_can_invite(uuid, boolean) to authenticated;
