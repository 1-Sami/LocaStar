-- The redesigned private-event page splits the guest list by answer (Coming /
-- No answer / Can't come) and shows a guest their invitation: who sent it, the
-- note, and their own answer. event_guests() gains:
--   myRsvp, myNote          the caller's own answer and the invitation's note
--   guests[].rsvp           everyone's answer, to whoever already sees the list
-- Additive keys only: the installed app ignores them, so this needs no gate.
create or replace function public.event_guests(event uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  ev locations;
  me uuid := auth.uid();
  is_host boolean;
  my_share location_shares;
  is_cohost boolean;
  my_inviter text;
begin
  select * into ev from locations where id = event;
  if not found or ev.visibility <> 'private' or me is null then
    return null;
  end if;

  is_host := ev.created_by = me;
  select * into my_share from location_shares
  where location_id = event and recipient_id = me
  order by created_at limit 1;
  if not is_host and my_share.id is null then
    return null;
  end if;
  is_cohost := not is_host and my_share.cohost = 'accepted';
  if not is_host and my_share.cohost is null and ev.publish_at > now() then
    return null;
  end if;

  if not is_host then
    select coalesce(p.username, p.display_name) into my_inviter
    from profiles p where p.id = my_share.sender_id;
  end if;

  return jsonb_build_object(
    'isHost', is_host,
    'isCohost', is_cohost,
    'myCohost', case when is_host then null else my_share.cohost end,
    'myRsvp', case when is_host then null else my_share.rsvp end,
    'myNote', case when is_host then null else my_share.note end,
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
      when is_host or is_cohost then coalesce((
        select jsonb_agg(jsonb_build_object(
          'shareId', case when is_host or (ls.cohost is null and ls.recipient_id <> me) then ls.id end,
          'cohostShareId', case when is_host then ls.id end,
          'userId', ls.recipient_id,
          'username', coalesce(p.username, p.display_name),
          'cohost', ls.cohost,
          'rsvp', ls.rsvp,
          'held', ls.notified_at is null,
          'invitedAt', ls.created_at,
          'invitedBy', case when ls.sender_id <> ev.created_by
                            then coalesce(s.username, s.display_name) end
        ) order by (ls.cohost = 'accepted') desc nulls last, coalesce(p.username, p.display_name))
        from location_shares ls
        join profiles p on p.id = ls.recipient_id
        left join profiles s on s.id = ls.sender_id
        where ls.location_id = event
      ), '[]'::jsonb)
      when ev.guests_see_guest_list then coalesce((
        select jsonb_agg(jsonb_build_object(
          'userId', ls.recipient_id,
          'username', coalesce(p.username, p.display_name),
          'cohost', case when ls.cohost = 'accepted' then 'accepted' end,
          'rsvp', ls.rsvp
        ) order by (ls.cohost = 'accepted') desc nulls last, coalesce(p.username, p.display_name))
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
$function$;
