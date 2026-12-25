-- The redesign changes that delete or drop something, applied apart from 0192
-- because such statements wait for the owner to confirm them.
--
-- respond_to_cohost_invite: as before, plus it stamps cohost_since (0192), so
-- "the co-host of longest standing takes over" has something to go by.
--
-- Cancel an event -------------------------------------------------------------
-- Cannot be undone. The page stays 7 days from today, with the reason, then
-- goes with its reviews and photos (the purge, in a later migration). People who liked or
-- bookmarked a public event — every guest of a private one — are told, also
-- if they turned event notifications off: a cancellation is not a reminder.

create or replace function public.cancel_event(event uuid, reason text)
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  ev locations;
  me uuid := auth.uid();
  why text := nullif(btrim(coalesce(reason, '')), '');
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into ev from locations where id = event for update;
  if not found or ev.kind <> 'activity' or ev.status not in ('active') then
    raise exception 'No such event' using errcode = 'P0002';
  end if;
  if ev.cancelled_at is not null then
    raise exception 'The event is already cancelled' using errcode = '22023';
  end if;
  if ev.expires_at is not null and ev.expires_at <= now() then
    raise exception 'The event has ended' using errcode = '22023';
  end if;

  -- Only the host cancels a private event; co-hosts cannot. A public event:
  -- its creator, or the staff of the organisation that runs it. A banned host
  -- may still cancel their own event.
  if not (
    (ev.visibility = 'private' and ev.created_by = me)
    or (ev.visibility = 'public' and (ev.created_by = me or manages_location(ev.id)))
  ) then
    raise exception 'Only the host can cancel this event' using errcode = '42501';
  end if;

  if why is not null and length(why) > 500 then
    raise exception 'The reason is too long' using errcode = '22001';
  end if;

  update locations set cancelled_at = now(), cancel_reason = why where id = event;

  insert into notifications (user_id, type, payload)
  select distinct u.user_id, 'event_cancelled',
         jsonb_build_object('location_id', ev.id, 'location_name', ev.name,
                            'private', ev.visibility = 'private', 'reason', why)
  from (
    select s.user_id from saves s where s.location_id = ev.id
    union
    select ls.recipient_id from location_shares ls where ls.location_id = ev.id
  ) u
  where u.user_id is distinct from me;

  -- It leaves everyone's lists now. Guests of a private event keep their
  -- invitation row, so the notification still opens the page for the week.
  delete from saves where location_id = ev.id;
  delete from list_items where location_id = ev.id;

  return now() + interval '7 days';
end;
$function$;

create or replace function public.respond_to_cohost_invite(event uuid, accept boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  s location_shares;
  ev locations;
begin
  select * into s from location_shares
  where location_id = event and recipient_id = auth.uid() and cohost = 'invited';
  if not found then
    raise exception 'No co-host invitation to answer';
  end if;
  select * into ev from locations where id = event;

  if accept then
    update location_shares set cohost = 'accepted', cohost_since = now() where id = s.id;
  else
    update location_shares
    set cohost = null,
        cohost_since = null,
        notified_at = case when ev.publish_at > now() then null else notified_at end
    where id = s.id;
  end if;

  delete from notifications
  where user_id = auth.uid() and type = 'cohost_invite' and payload->>'location_id' = event::text;
end;
$function$;

revoke execute on function public.cancel_event(uuid, text) from public, anon;
grant execute on function public.cancel_event(uuid, text) to authenticated;

-- "Fixed" as an outcome of a report (mark_report_fixed, 0192). The check
-- listed the four outcomes there were; widening it means replacing it.
alter table location_reports drop constraint location_reports_resolution_action_check;
alter table location_reports add constraint location_reports_resolution_action_check
  check (resolution_action is null or resolution_action in ('dismissed', 'warned', 'hidden', 'removed', 'fixed'));
