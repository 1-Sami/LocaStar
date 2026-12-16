-- Co-hosts for private events: step 3 of the plan agreed with the owner on
-- 2026-12-16.
--
-- The host picks someone already on the guest list and asks them to co-host;
-- they accept or decline on the event's page. A co-host can invite and remove
-- ordinary guests, and edit the event's details, categories and photos. They
-- cannot delete the event, change the host's two switches, remove the host,
-- or add or remove co-hosts — those stay the host's alone.
--
-- A co-host is a guest whose invitation carries location_shares.cohost:
-- 'invited' (asked, not yet answered) or 'accepted'. Leaving the event
-- deletes the row as it always did, and with it the role. Keeping it on the
-- share rather than in a table of its own means "is X a co-host" can never
-- disagree with "is X invited".
--
-- Every cross-table check goes through a SECURITY DEFINER helper: a policy on
-- location_shares that reads locations, or the reverse, recurses (0174).
--
-- A co-host may see the event before its publish date — they are helping to
-- prepare it — and so may someone asked to co-host, who has to see what they
-- are agreeing to. Their ordinary "shared with you" notification is then
-- superseded by the co-host one.
--
-- A co-host's edits are not written to the moderation edit log. That log is
-- read by moderators, who may not see a private event unless it is reported
-- (0167); the host's own edits were never logged either.

alter table public.location_shares
  add column if not exists cohost text check (cohost in ('invited', 'accepted'));

/* The caller co-hosts this private event (or, with pending, has been asked to). */
create or replace function public.is_event_cohost(loc uuid, include_pending boolean default false)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from location_shares s
    join locations l on l.id = s.location_id
    where s.location_id = loc
      and s.recipient_id = auth.uid()
      and l.visibility = 'private'
      and (s.cohost = 'accepted' or (include_pending and s.cohost = 'invited'))
  );
$$;
-- anon needs EXECUTE too: the locations read policy names this function and
-- applies to signed-out visitors, and Postgres checks the grant when the
-- query starts, whether or not the branch is ever reached. For anon,
-- auth.uid() is null, so it is always false.
revoke execute on function public.is_event_cohost(uuid, boolean) from public;
grant execute on function public.is_event_cohost(uuid, boolean) to anon, authenticated;

/* ------------------------------------------------------------ seeing it -- */

drop policy if exists "locations are readable based on visibility" on public.locations;
create policy "locations are readable based on visibility"
on public.locations
for select
using (
  created_by = (select auth.uid())
  or ((select is_moderator()) and (visibility = 'public' or id in (select reported_location_ids())))
  or (
    status = 'active'
    and publish_at <= now()
    and (
      visibility = 'public'
      or exists (
        select 1 from location_shares ls
        where ls.location_id = locations.id and ls.recipient_id = (select auth.uid())
      )
    )
  )
  -- Written last and behind the cheap test, so the 99% of rows that are
  -- public never call the function.
  or (visibility = 'private' and is_event_cohost(id, true))
);

create or replace function public.can_view_location(target_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from locations l
    where l.id = target_location_id
      and (
        l.created_by = auth.uid()
        or (
          is_admin()
          and (l.visibility = 'public' or l.id in (select reported_location_ids()))
        )
        or (
          l.status = 'active'
          and l.publish_at <= now()
          and (
            l.visibility = 'public'
            or exists (
              select 1 from location_shares ls
              where ls.location_id = l.id and ls.recipient_id = auth.uid()
            )
          )
        )
        or (l.visibility = 'private' and is_event_cohost(l.id, true))
      )
  );
$$;

/* ------------------------------------------------------------ editing it -- */

drop policy if exists "co-hosts edit private events" on public.locations;
create policy "co-hosts edit private events"
on public.locations
for update
to authenticated
using (visibility = 'private' and not is_banned() and is_event_cohost(id))
with check (visibility = 'private' and not is_banned() and is_event_cohost(id));

/*
 * restrict_creator_location_update() as before, with a co-host branch: the
 * creator's freeze list, plus everything that is the host's call — who can
 * see it, whether the creator is credited, and the two guest switches.
 */
create or replace function public.restrict_creator_location_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('locastar.rating_refresh', true), 'off') = 'on' then
    return new;
  end if;

  if coalesce(current_setting('locastar.account_delete', true), 'off') = 'on' then
    return new;
  end if;

  if auth.uid() is null
     or is_moderator() then
    return new;
  end if;

  if (is_partner() or (old.claimed_by = auth.uid() and old.is_verified = true))
     and not is_banned() then
    new.kind := old.kind;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.is_claimed := old.is_claimed;
    new.claimed_by := old.claimed_by;
    new.status := old.status;
    new.removed_at := old.removed_at;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    new.google_place_id := old.google_place_id;
    new.is_verified := old.is_verified;
    new.is_boosted := old.is_boosted;
    new.visibility := old.visibility;
    new.import_batch := old.import_batch;
    new.creator_visible := old.creator_visible;
    return new;
  end if;

  if old.created_by = auth.uid()
     and not is_banned() then
    new.kind := old.kind;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.is_claimed := old.is_claimed;
    new.claimed_by := old.claimed_by;
    new.status := old.status;
    new.removed_at := old.removed_at;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    new.google_place_id := old.google_place_id;
    new.is_verified := old.is_verified;
    new.is_boosted := old.is_boosted;
    new.creator_visible := old.creator_visible and new.creator_visible;
    return new;
  end if;

  if old.visibility = 'private'
     and is_event_cohost(old.id)
     and not is_banned() then
    new.kind := old.kind;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.is_claimed := old.is_claimed;
    new.claimed_by := old.claimed_by;
    new.status := old.status;
    new.removed_at := old.removed_at;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    new.google_place_id := old.google_place_id;
    new.is_verified := old.is_verified;
    new.is_boosted := old.is_boosted;
    new.visibility := old.visibility;
    new.import_batch := old.import_batch;
    new.creator_visible := old.creator_visible;
    new.guests_see_guest_list := old.guests_see_guest_list;
    new.guests_can_invite := old.guests_can_invite;
    return new;
  end if;

  new.kind := old.kind;
  new.name := old.name;
  new.description := old.description;
  new.address := old.address;
  new.city := old.city;
  new.country := old.country;
  new.geom := old.geom;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.is_claimed := old.is_claimed;
  new.claimed_by := old.claimed_by;
  new.phone := old.phone;
  new.email := old.email;
  new.website := old.website;
  new.hours := old.hours;
  new.status := old.status;
  new.removed_at := old.removed_at;
  new.avg_rating := old.avg_rating;
  new.review_count := old.review_count;
  new.google_place_id := old.google_place_id;
  new.is_verified := old.is_verified;
  new.visibility := old.visibility;
  new.expires_at := old.expires_at;
  new.is_boosted := old.is_boosted;
  new.other_category_detail := old.other_category_detail;
  new.hours_not_applicable := old.hours_not_applicable;
  new.creator_visible := old.creator_visible and new.creator_visible;

  return new;
end;
$$;

/* log_location_edited() as before, skipping a private event's own people. */
create or replace function public.log_location_edited()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ignored constant text[] := array[
    'id', 'geom', 'search_text', 'avg_rating', 'review_count', 'status', 'removed_at'
  ];
  before_row jsonb := to_jsonb(old);
  after_row jsonb := to_jsonb(new);
  changes jsonb := '{}'::jsonb;
  col text;
begin
  if coalesce(current_setting('locastar.rating_refresh', true), 'off') = 'on'
     or coalesce(current_setting('locastar.account_delete', true), 'off') = 'on'
     or auth.uid() is null
     or auth.uid() = old.created_by
     or (old.visibility = 'private' and is_event_cohost(old.id)) then
    return new;
  end if;

  for col in select key from jsonb_each(after_row) loop
    if not (col = any (ignored)) and before_row -> col is distinct from after_row -> col then
      changes := changes || jsonb_build_object(
        col, jsonb_build_object('from', before_row -> col, 'to', after_row -> col)
      );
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
$$;

drop policy if exists "co-hosts tag private events" on public.location_categories;
create policy "co-hosts tag private events"
on public.location_categories
for all
to authenticated
using (not is_banned() and is_event_cohost(location_id))
with check (not is_banned() and is_event_cohost(location_id));

drop policy if exists "co-hosts add photos to private events" on public.location_photos;
create policy "co-hosts add photos to private events"
on public.location_photos
for insert
to authenticated
with check (auth.uid() = user_id and not is_banned() and is_event_cohost(location_id));

-- The host and co-hosts tidy each other's photos; until now only a photo's
-- uploader (or a moderator) could delete it.
drop policy if exists "hosts remove private event photos" on public.location_photos;
create policy "hosts remove private event photos"
on public.location_photos
for delete
to authenticated
using (is_private_event_host(location_id) or is_event_cohost(location_id));

/* ------------------------------------------------------- the guest list -- */

drop policy if exists "host sees guests" on public.location_shares;
create policy "host sees guests"
on public.location_shares
for select
to authenticated
using (is_private_event_host(location_id) or is_event_cohost(location_id));

-- A co-host removes ordinary guests only: never another co-host (that is
-- managing co-hosts), and the host has no row here to remove.
drop policy if exists "host removes guests" on public.location_shares;
create policy "host removes guests"
on public.location_shares
for delete
to authenticated
using (is_private_event_host(location_id) or (cohost is null and is_event_cohost(location_id)));

/* 0173's guest branch, plus co-hosts: no switch needed, and before the publish date too. */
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
      and recipient <> l.created_by
      and not exists (
        select 1 from user_blocks b
        where (b.blocker_id = l.created_by and b.blocked_id = recipient)
           or (b.blocker_id = recipient and b.blocked_id = l.created_by)
      )
      and (
        is_event_cohost(l.id)
        or (
          l.guests_can_invite
          and l.status = 'active'
          and (l.publish_at is null or l.publish_at <= now())
          and exists (
            select 1 from location_shares s
            where s.location_id = l.id and s.recipient_id = auth.uid()
          )
        )
      )
  );
$$;

/* -------------------------------------------- asking, answering, ending -- */

/* Host only: ask a guest to co-host. */
create or replace function public.invite_cohost(share uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s location_shares;
  ev locations;
  host_name text;
begin
  select * into s from location_shares where id = share;
  if not found then
    raise exception 'Invitation not found';
  end if;
  select * into ev from locations where id = s.location_id;
  if ev.created_by is distinct from auth.uid() or ev.visibility <> 'private' or is_banned() then
    raise exception 'Only the host of a private event can choose co-hosts';
  end if;
  if s.cohost is not null then
    return;
  end if;

  update location_shares
  set cohost = 'invited',
      -- They can see the event from now on; the co-host notification below
      -- stands in for the held "shared with you" one.
      notified_at = coalesce(notified_at, now())
  where id = share;

  select coalesce(username, display_name, 'Someone') into host_name from profiles where id = ev.created_by;
  insert into notifications (user_id, type, payload)
  values (s.recipient_id, 'cohost_invite', jsonb_build_object(
    'location_id', ev.id,
    'location_name', ev.name,
    'sender_name', host_name
  ));
end;
$$;

/* The person asked: yes or no. No leaves them an ordinary guest. */
create or replace function public.respond_to_cohost_invite(event uuid, accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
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
    update location_shares set cohost = 'accepted' where id = s.id;
  else
    update location_shares
    set cohost = null,
        -- Back to an ordinary guest: if the event is not out yet, their
        -- invitation waits for the publish date again, as everyone else's.
        notified_at = case when ev.publish_at > now() then null else notified_at end
    where id = s.id;
  end if;

  delete from notifications
  where user_id = auth.uid() and type = 'cohost_invite' and payload->>'location_id' = event::text;
end;
$$;

/* Host only: a co-host (or an unanswered ask) goes back to being a guest. */
create or replace function public.remove_cohost(share uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s location_shares;
begin
  select * into s from location_shares where id = share;
  if not found or not is_private_event_host(s.location_id) then
    raise exception 'Only the host of a private event can choose co-hosts';
  end if;
  update location_shares set cohost = null where id = share;
  delete from notifications
  where user_id = s.recipient_id and type = 'cohost_invite' and payload->>'location_id' = s.location_id::text;
end;
$$;

revoke execute on function public.invite_cohost(uuid) from public, anon;
revoke execute on function public.respond_to_cohost_invite(uuid, boolean) from public, anon;
revoke execute on function public.remove_cohost(uuid) from public, anon;
grant execute on function public.invite_cohost(uuid) to authenticated;
grant execute on function public.respond_to_cohost_invite(uuid, boolean) to authenticated;
grant execute on function public.remove_cohost(uuid) to authenticated;

/*
 * The guest-list clean-up on delete (0171) also takes an unanswered co-host
 * ask, so someone removed from the event is not left holding one.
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
      and type in ('share', 'cohost_invite')
      and payload->>'location_id' = old.location_id::text;
  end if;
  return old;
end;
$$;

/*
 * event_guests() for three viewers now:
 *   host     — everyone, both switches, and co-host controls;
 *   co-host  — everyone, with shareId on the ordinary guests they may remove;
 *   guest    — as before (0173), plus myCohost when they have been asked.
 * Someone asked to co-host may look before the publish date; other guests may not.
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
          -- The host may remove anyone; a co-host only ordinary guests, not themselves.
          'shareId', case when is_host or (ls.cohost is null and ls.recipient_id <> me) then ls.id end,
          'cohostShareId', case when is_host then ls.id end,
          'userId', ls.recipient_id,
          'username', coalesce(p.username, p.display_name),
          'cohost', ls.cohost,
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
          'cohost', case when ls.cohost = 'accepted' then 'accepted' end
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
$$;

/* The push sweep (0169) learns the new type. */
create or replace function public.claim_pending_notification_pushes()
returns table(push_token text, platform text, type text, payload jsonb, locale text)
language sql
security definer
set search_path = public
as $$
  with claimed as (
    update notifications
    set pushed_at = now()
    where pushed_at is null
      and type in ('friend_request', 'friend_accepted', 'share', 'list_share', 'role_granted', 'role_invite', 'cohost_invite')
      and read_at is null
    returning id, user_id, type, payload
  )
  select dt.token, dt.platform, c.type, c.payload, coalesce(p.locale, 'en')
  from claimed c
  join profiles p on p.id = c.user_id
  join device_tokens dt on dt.user_id = c.user_id;
$$;
