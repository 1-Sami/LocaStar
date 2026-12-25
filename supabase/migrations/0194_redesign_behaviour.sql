-- The redesign's behaviour: everything that reacts on its own — cron jobs and
-- triggers — rather than being called by the new screens.
--
-- Every piece checks redesign_live() (0190) and keeps today's behaviour while
-- the flag is off, because the live app (1.3.49) would misread what the new
-- rules produce. One exception, marked below, is a plain bug fix.
--
-- All of it is in one migration because statements that delete wait for the
-- owner to confirm them, and one confirmation is easier than seven.
--
--  1. Policies may call redesign_live(), so anon and authenticated may run it.
--  2. An ended event: people who liked or bookmarked it can open and review it
--     for 7 more days; then only the creator; 30 days after it ended it is
--     deleted with its reviews and photos. Today it is retired at once, its
--     saves deleted, and its reviews and photos purged the same night.
--  3. Points for an ended event are written to contribution_credits before it
--     is deleted, so "Event host III" stays reachable.
--  4. A cancelled event's page goes 7 days after it was cancelled.
--  5. A removed list is deleted for good after 30 days.
--  6. Reminders: the day before and the same day (about three hours before,
--     never at night), to people who bookmarked it, are invited or said yes —
--     not to people who only liked it, and not to guests who can't come.
--     Unanswered guests are asked if they are coming. The last-day reminder
--     stays. The job runs hourly; while the flag is off, the old logic runs
--     once a day at the hour it always did.
--  7. Notifications: a list you saved disappears; an event you saved changes
--     date or address; your claim is answered; your ban suggestion is answered.
--  8. When a host deletes their account, the co-host of longest standing takes
--     the event over; with none, it is cancelled and the guests are told.

-- 1 ------------------------------------------------------------------------

grant execute on function public.redesign_live() to anon, authenticated;

-- 2 ------------------------------------------------------------------------

create policy "likers see a just-ended event" on locations
  for select using (
    status = 'past' and visibility = 'public'
    and expires_at > now() - interval '7 days'
    and (select redesign_live())
    and exists (select 1 from saves s where s.location_id = locations.id and s.user_id = (select auth.uid()))
  );

-- Reviews are readable where can_view_location() says so; it learns the same
-- 7-day window, so the page shows its reviews to the same people.
create or replace function public.can_view_location(target_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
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
        or (
          l.status = 'past' and l.visibility = 'public'
          and l.expires_at > now() - interval '7 days'
          and redesign_live()
          and exists (select 1 from saves s where s.location_id = l.id and s.user_id = auth.uid())
        )
      )
  );
$function$;

create or replace function public.retire_expired_activities()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  retired uuid[];
  window_closed uuid[];
begin
  with done as (
    update locations
       set status = 'past'
     where kind = 'activity'
       and status = 'active'
       and expires_at is not null
       and expires_at < now()
       and not coalesce(is_boosted, false)
    returning id
  )
  select coalesce(array_agg(id), '{}') into retired from done;

  if not redesign_live() then
    if array_length(retired, 1) is null then
      return 0;
    end if;

    delete from saves where location_id = any(retired);

    delete from notifications n
     where n.payload ? 'location_id'
       and n.payload ->> 'location_id' ~ '^[0-9a-fA-F-]{36}$'
       and (n.payload ->> 'location_id')::uuid = any(retired);

    return array_length(retired, 1);
  end if;

  -- The saves stay a week: they are what lets people open and review it.
  -- Reminders about it are pointless now.
  if array_length(retired, 1) is not null then
    delete from notifications n
     where n.type = 'activity_reminder'
       and n.payload ->> 'location_id' ~ '^[0-9a-fA-F-]{36}$'
       and (n.payload ->> 'location_id')::uuid = any(retired);
  end if;

  select coalesce(array_agg(l.id), '{}') into window_closed
  from locations l
  where l.kind = 'activity' and l.status = 'past'
    and l.expires_at < now() - interval '7 days'
    and exists (select 1 from saves s where s.location_id = l.id);

  if array_length(window_closed, 1) is not null then
    delete from saves where location_id = any(window_closed);
  end if;

  return coalesce(array_length(retired, 1), 0);
end;
$function$;

-- 3 ------------------------------------------------------------------------
-- Mirrors what achievement_counts_of() counts for a live event, so the points
-- are the same before and after: the event for its creator; reviews of at
-- least 20 characters, the first review of it, reviews with a photo; photos,
-- the first one separately. Only events that ended — a removed or cancelled
-- one earns nothing, as with places ("if a moderator removes something, its
-- points go too").

create or replace function public.archive_event_credits()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  cats text[];
  first_review uuid;
  first_photo uuid;
begin
  if not redesign_live()
     or old.kind <> 'activity' or old.status <> 'past'
     or old.visibility <> 'public' or old.import_batch is not null
     or old.cancelled_at is not null then
    return old;
  end if;

  cats := coalesce(array(
    select c.slug from location_categories lc join categories c on c.id = lc.category_id
    where lc.location_id = old.id
  ), '{}');

  if old.created_by is not null then
    insert into contribution_credits (user_id, kind, location_id, city, category_slugs, earned_at)
    values (old.created_by, 'event_added', old.id, old.city, cats, old.created_at)
    on conflict do nothing;
  end if;

  select r.id into first_review from reviews r
  where r.location_id = old.id and r.status = 'visible'
  order by r.created_at, r.id limit 1;

  insert into contribution_credits (user_id, kind, location_id, city, category_slugs, earned_at)
  select r.user_id, k.kind, old.id, old.city, cats, r.created_at
  from reviews r
  cross join lateral (
    select 'review'::text as kind
    union all select 'first_review' where r.id = first_review
    union all select 'review_with_photo' where exists (
      select 1 from review_photos rp
      where rp.review_id = r.id and rp.hidden_at is null and rp.removed_at is null
    )
  ) k
  where r.location_id = old.id and r.status = 'visible' and r.user_id is not null
    and length(btrim(coalesce(r.body, ''))) >= 20
  on conflict do nothing;

  select p.id into first_photo from location_photos p
  where p.location_id = old.id and p.hidden_at is null and p.removed_at is null
  order by p.created_at, p.id limit 1;

  insert into contribution_credits (user_id, kind, location_id, city, category_slugs, earned_at)
  select p.user_id, case when p.id = first_photo then 'first_photo' else 'photo' end,
         old.id, old.city, cats, p.created_at
  from location_photos p
  where p.location_id = old.id and p.hidden_at is null and p.removed_at is null and p.user_id is not null
  on conflict do nothing;

  return old;
end;
$function$;

create trigger locations_archive_event_credits
  before delete on public.locations
  for each row execute function public.archive_event_credits();

-- 2 and 4: what the nightly purge deletes --------------------------------------
-- Old rules stay for the branches marked "flag off". With the flag on, an ended
-- event keeps its reviews and photos until the whole event goes at 30 days.

create or replace function public.expired_removed_content()
returns table (kind text, row_id uuid, storage_paths text[])
language sql
security definer
set search_path to 'public'
as $function$
  with cutoff as (select now() - interval '30 days' as before),
  flag as (select redesign_live() as live)
  select 'location', l.id,
         coalesce(
           array(select lp.storage_path from location_photos lp where lp.location_id = l.id)
           || array(
                select rp.storage_path from review_photos rp
                join reviews r on r.id = rp.review_id
                where r.location_id = l.id
              ),
           '{}'::text[]
         )
  from locations l, cutoff
  where l.status = 'removed' and l.removed_at is not null and l.removed_at < cutoff.before

  union all

  select 'review', r.id,
         coalesce(array(select rp.storage_path from review_photos rp where rp.review_id = r.id), '{}'::text[])
  from reviews r, cutoff
  where r.status = 'removed' and r.removed_at is not null and r.removed_at < cutoff.before
    and not exists (
      select 1 from locations l where l.id = r.location_id
        and l.status = 'removed' and l.removed_at < cutoff.before
    )

  union all

  -- flag off: an ended event's reviews go the night it ends
  select 'review', r.id,
         coalesce(array(select rp.storage_path from review_photos rp where rp.review_id = r.id), '{}'::text[])
  from reviews r
  join locations l on l.id = r.location_id, flag
  where l.kind = 'activity' and l.status = 'past' and not flag.live

  union all

  -- flag off: and its photos
  select 'location_photo', lp.id, array[lp.storage_path]
  from location_photos lp
  join locations l on l.id = lp.location_id, flag
  where l.kind = 'activity' and l.status = 'past' and not flag.live

  union all

  select 'location_photo', lp.id, array[lp.storage_path]
  from location_photos lp, cutoff
  where lp.removed_at is not null and lp.removed_at < cutoff.before
    and not exists (
      select 1 from locations l where l.id = lp.location_id
        and l.status = 'removed' and l.removed_at < cutoff.before
    )
    and not exists (
      select 1 from locations l where l.id = lp.location_id
        and l.kind = 'activity' and l.status = 'past'
    )

  union all

  select 'review_photo', rp.id, array[rp.storage_path]
  from review_photos rp
  join reviews r on r.id = rp.review_id, cutoff
  where rp.removed_at is not null and rp.removed_at < cutoff.before
    and not exists (
      select 1 from reviews r2 where r2.id = rp.review_id
        and r2.status = 'removed' and r2.removed_at < cutoff.before
    )
    and not exists (
      select 1 from locations l where l.id = r.location_id
        and ((l.status = 'removed' and l.removed_at < cutoff.before)
             or (l.kind = 'activity' and l.status = 'past'))
    )

  union all

  -- flag on: the whole event, 30 days after it ended or 7 days after it was
  -- cancelled, whichever comes first; the cascade takes reviews and photos
  select 'location', l.id,
         coalesce(
           array(select lp.storage_path from location_photos lp where lp.location_id = l.id)
           || array(
                select rp.storage_path from review_photos rp
                join reviews r on r.id = rp.review_id
                where r.location_id = l.id
              ),
           '{}'::text[]
         )
  from locations l, cutoff, flag
  where flag.live and l.kind = 'activity' and l.status <> 'removed'
    and (
      (l.status = 'past' and l.expires_at < cutoff.before)
      or (l.cancelled_at is not null and l.cancelled_at < now() - interval '7 days')
    );
$function$;

-- 5 ------------------------------------------------------------------------

create or replace function public.purge_removed_lists()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  n integer;
begin
  if not redesign_live() then
    return 0;
  end if;
  with gone as (
    delete from lists where removed_at is not null and removed_at < now() - interval '30 days'
    returning 1
  )
  select count(*) into n from gone;
  return n;
end;
$function$;

select cron.schedule('purge-removed-lists', '30 4 * * *', 'select public.purge_removed_lists();');

-- 6 ------------------------------------------------------------------------

alter table activity_reminder_sends drop constraint activity_reminder_sends_kind_check;
alter table activity_reminder_sends add constraint activity_reminder_sends_kind_check
  check (kind in ('start', 'same_day', 'last_day'));

create or replace function public.claim_activity_reminders()
returns table (push_token text, platform text, location_id uuid, activity_name text,
               starts_at timestamptz, kind text, locale text)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  local_hour integer := extract(hour from now() at time zone 'Europe/Stockholm');
begin
  if not redesign_live() then
    -- Today's rules, at the hour the daily job always ran (08:00 UTC), now
    -- that the job itself runs every hour.
    if extract(hour from now() at time zone 'UTC') <> 8 then
      return;
    end if;

    return query
    with bounds as (
      select
        (date_trunc('day', now() at time zone 'Europe/Stockholm') + interval '1 day')
          at time zone 'Europe/Stockholm' as tomorrow_start,
        (date_trunc('day', now() at time zone 'Europe/Stockholm') + interval '2 days')
          at time zone 'Europe/Stockholm' as tomorrow_end,
        date_trunc('day', now() at time zone 'Europe/Stockholm')                  as today_local
    ),
    eligible as (
      select s.user_id, l.id as loc_id, l.name, l.starts_at as st, l.expires_at as ex
      from locations l
      join saves s on s.location_id = l.id
      join profiles p on p.id = s.user_id
      where l.kind = 'activity'
        and l.status = 'active'
        and coalesce((p.notification_preferences ->> 'reminders')::boolean, true)
        and not exists (
          select 1 from user_bans ub
          where ub.user_id = s.user_id
            and ub.status in ('pending', 'active')
            and (ub.expires_at is null or ub.expires_at > now())
        )
        and (
          l.visibility = 'public'
          or l.created_by = s.user_id
          or exists (
            select 1 from location_shares ls
            where ls.location_id = l.id and ls.recipient_id = s.user_id
          )
        )
    ),
    due as (
      select distinct e.user_id, e.loc_id, e.name, e.st, 'start' as k
      from eligible e
      cross join bounds b
      where e.st >= b.tomorrow_start
        and e.st <  b.tomorrow_end

      union all

      select distinct e.user_id, e.loc_id, e.name, e.st, 'last_day' as k
      from eligible e
      cross join bounds b
      where e.ex is not null
        and date_trunc('day', e.ex at time zone 'Europe/Stockholm') = b.today_local
        and date_trunc('day', e.ex at time zone 'Europe/Stockholm')
          > date_trunc('day', e.st at time zone 'Europe/Stockholm')
        and e.st <= now()
        and e.ex > now()
    ),
    claimed as (
      insert into activity_reminder_sends (location_id, user_id, kind)
      select d.loc_id, d.user_id, d.k from due d
      on conflict (location_id, user_id, kind) do nothing
      returning activity_reminder_sends.location_id as loc_id, activity_reminder_sends.user_id as uid, activity_reminder_sends.kind as k
    ),
    noted as (
      insert into notifications (user_id, type, payload)
      select c.uid, 'activity_reminder',
             jsonb_build_object('location_id', c.loc_id, 'location_name', d.name, 'starts_at', d.st, 'kind', c.k)
      from claimed c
      join due d on d.loc_id = c.loc_id and d.user_id = c.uid and d.k = c.k
      returning 1
    )
    select dt.token, dt.platform, c.loc_id, d.name, d.st, c.k, coalesce(p.locale, 'en')
    from claimed c
    join due d on d.loc_id = c.loc_id and d.user_id = c.uid and d.k = c.k
    join profiles p on p.id = c.uid
    join device_tokens dt on dt.user_id = c.uid;
    return;
  end if;

  -- Never at night.
  if local_hour < 8 or local_hour >= 22 then
    return;
  end if;

  return query
  with bounds as (
    select date_trunc('day', now() at time zone 'Europe/Stockholm') as today_local
  ),
  base as (
    select l.* from locations l
    where l.kind = 'activity' and l.status = 'active' and l.cancelled_at is null
      and l.publish_at <= now()
  ),
  eligible as (
    -- Bookmarks. Likes alone get no reminder.
    select s.user_id, l.id as loc_id, l.name, l.starts_at as st, l.expires_at as ex, false as ask
    from base l
    join saves s on s.location_id = l.id and s.kind = 'bucket_list'
    where l.visibility = 'public'
       or l.created_by = s.user_id
       or exists (select 1 from location_shares ls where ls.location_id = l.id and ls.recipient_id = s.user_id)

    union all

    -- Guests, co-hosts included, unless they said they can't come. Those who
    -- have not answered are asked.
    select ls.recipient_id, l.id, l.name, l.starts_at, l.expires_at, ls.rsvp is null
    from base l
    join location_shares ls on ls.location_id = l.id
    where l.visibility = 'private' and ls.rsvp is distinct from 'cant'
  ),
  people as (
    -- One reminder per person, however many reasons they have to get one.
    select e.user_id, e.loc_id, e.name, e.st, e.ex, bool_and(e.ask) as ask
    from eligible e
    join profiles p on p.id = e.user_id
    where coalesce((p.notification_preferences ->> 'reminders')::boolean, true)
      and not exists (
        select 1 from user_bans ub
        where ub.user_id = e.user_id
          and ub.status in ('pending', 'active')
          and (ub.expires_at is null or ub.expires_at > now())
      )
    group by e.user_id, e.loc_id, e.name, e.st, e.ex
  ),
  due as (
    -- The day before, from 10:00.
    select pe.user_id, pe.loc_id, pe.name, pe.st, 'start' as k, pe.ask
    from people pe, bounds b
    where date_trunc('day', pe.st at time zone 'Europe/Stockholm') = b.today_local + interval '1 day'
      and local_hour >= 10

    union all

    -- The same day, about three hours before; an early start is reminded at
    -- 08:00, and one before 08:00 is not reminded that day at all.
    select pe.user_id, pe.loc_id, pe.name, pe.st, 'same_day', false
    from people pe, bounds b
    where date_trunc('day', pe.st at time zone 'Europe/Stockholm') = b.today_local
      and pe.st > now()
      and now() >= greatest(pe.st - interval '3 hours',
                            (b.today_local + interval '8 hours') at time zone 'Europe/Stockholm')

    union all

    -- The last day of an event that runs several days, from 09:00.
    select pe.user_id, pe.loc_id, pe.name, pe.st, 'last_day', false
    from people pe, bounds b
    where pe.ex is not null
      and date_trunc('day', pe.ex at time zone 'Europe/Stockholm') = b.today_local
      and date_trunc('day', pe.ex at time zone 'Europe/Stockholm')
        > date_trunc('day', pe.st at time zone 'Europe/Stockholm')
      and pe.st <= now() and pe.ex > now()
      and local_hour >= 9
  ),
  claimed as (
    insert into activity_reminder_sends (location_id, user_id, kind)
    select d.loc_id, d.user_id, d.k from due d
    on conflict (location_id, user_id, kind) do nothing
    returning activity_reminder_sends.location_id as loc_id, activity_reminder_sends.user_id as uid, activity_reminder_sends.kind as k
  ),
  noted as (
    insert into notifications (user_id, type, payload)
    select c.uid, 'activity_reminder',
           jsonb_build_object('location_id', c.loc_id, 'location_name', d.name,
                              'starts_at', d.st, 'kind', c.k, 'ask', d.ask)
    from claimed c
    join due d on d.loc_id = c.loc_id and d.user_id = c.uid and d.k = c.k
    returning 1
  )
  select dt.token, dt.platform, c.loc_id, d.name, d.st,
         case when c.k = 'start' and d.ask then 'start_ask' else c.k end,
         coalesce(p.locale, 'en')
  from claimed c
  join due d on d.loc_id = c.loc_id and d.user_id = c.uid and d.k = c.k
  join profiles p on p.id = c.uid
  join device_tokens dt on dt.user_id = c.uid;
end;
$function$;

revoke execute on function public.claim_activity_reminders() from public, anon, authenticated;

select cron.alter_job(
  (select jobid from cron.job where jobname = 'send-activity-reminders'),
  schedule := '5 * * * *'
);

-- 7 ------------------------------------------------------------------------

-- A list you saved disappears. Made private: people who saved it, or got it
-- from someone other than its owner, lose it; the people the owner shared it
-- with keep it. Removed by a moderator or deleted: everyone loses it. The
-- notification carries no list_id, so delete_notifications_for_list leaves it.
create or replace function public.notify_list_lost()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  lost uuid[];
  l lists := coalesce(new, old);
begin
  if not redesign_live() then
    return l;
  end if;

  if tg_op = 'UPDATE' and old.is_public and not new.is_public and new.removed_at is null then
    select coalesce(array_agg(distinct u), '{}') into lost from (
      select s.user_id as u from list_saves s
      where s.list_id = new.id and s.user_id <> new.user_id
      union
      select sh.recipient_id from list_shares sh
      where sh.list_id = new.id and sh.sender_id <> new.user_id
    ) x
    where not exists (
      select 1 from list_shares o
      where o.list_id = new.id and o.recipient_id = x.u and o.sender_id = new.user_id
    );
    delete from list_saves where list_id = new.id and user_id = any(lost);
    delete from list_shares where list_id = new.id and sender_id <> new.user_id and recipient_id = any(lost);

  elsif tg_op = 'UPDATE' and old.removed_at is null and new.removed_at is not null then
    select coalesce(array_agg(distinct u), '{}') into lost from (
      select s.user_id as u from list_saves s where s.list_id = new.id
      union
      select sh.recipient_id from list_shares sh where sh.list_id = new.id
    ) x where x.u <> new.user_id;

  elsif tg_op = 'DELETE' and old.removed_at is null then
    select coalesce(array_agg(distinct u), '{}') into lost from (
      select s.user_id as u from list_saves s where s.list_id = old.id
      union
      select sh.recipient_id from list_shares sh where sh.list_id = old.id
    ) x where x.u <> old.user_id;

  else
    return l;
  end if;

  insert into notifications (user_id, type, payload)
  select u, 'list_lost', jsonb_build_object('list_name', l.name)
  from unnest(lost) u;

  return l;
end;
$function$;

create trigger lists_notify_lost_update
  after update of is_public, removed_at on public.lists
  for each row execute function public.notify_list_lost();

create trigger lists_notify_lost_delete
  before delete on public.lists
  for each row execute function public.notify_list_lost();

-- An event you saved changes date or address. Reminders follow the new date:
-- the sends already claimed for it are forgotten.
create or replace function public.notify_event_changed()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  what text[] := '{}';
begin
  if not redesign_live()
     or new.kind <> 'activity' or new.status <> 'active' or new.cancelled_at is not null then
    return new;
  end if;

  if new.starts_at is distinct from old.starts_at or new.expires_at is distinct from old.expires_at then
    what := what || 'date'::text;
  end if;
  if new.address is distinct from old.address or new.geom::text is distinct from old.geom::text then
    what := what || 'address'::text;
  end if;
  if cardinality(what) = 0 then
    return new;
  end if;

  insert into notifications (user_id, type, payload)
  select distinct u, 'event_changed',
         jsonb_build_object('location_id', new.id, 'location_name', new.name, 'what', to_jsonb(what))
  from (
    select s.user_id as u from saves s where s.location_id = new.id
    union
    select ls.recipient_id from location_shares ls
    where ls.location_id = new.id and new.visibility = 'private' and ls.rsvp is distinct from 'cant'
  ) x
  where u is distinct from auth.uid();

  if 'date' = any(what) then
    delete from activity_reminder_sends
    where activity_reminder_sends.location_id = new.id and activity_reminder_sends.kind in ('start', 'same_day');
  end if;
  return new;
end;
$function$;

create trigger locations_notify_event_changed
  after update of starts_at, expires_at, address, geom on public.locations
  for each row execute function public.notify_event_changed();

-- Your claim is answered (0189's trigger, which already logs the decision).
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

  if redesign_live() and new.user_id is not null then
    insert into notifications (user_id, type, payload)
    select new.user_id, 'claim_answered',
           jsonb_build_object('location_id', l.id, 'location_name', l.name,
                              'approved', new.status = 'approved',
                              'answer', case when new.status = 'rejected' then mask_contact_details(decision) end)
    from locations l where l.id = new.location_id;
  end if;

  new.verification_notes := null;
  return new;
end;
$function$;

-- Your ban suggestion is answered. Only admins may see who did what (0187), so
-- the ambassador hears the outcome, not who decided it.
create or replace function public.notify_ban_suggestion_answered()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not redesign_live()
     or old.status <> 'pending' or new.status not in ('active', 'reversed')
     or new.issued_by is null or new.issued_by = new.reviewed_by then
    return new;
  end if;

  insert into notifications (user_id, type, payload)
  select new.issued_by, 'ban_suggestion_answered',
         jsonb_build_object('username', p.username, 'banned', new.status = 'active')
  from profiles p where p.id = new.user_id;
  return new;
end;
$function$;

create trigger user_bans_notify_suggestion_answered
  after update of status on public.user_bans
  for each row execute function public.notify_ban_suggestion_answered();

-- 8 ------------------------------------------------------------------------

create or replace function public.hand_over_private_events()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  ev record;
  heir uuid;
begin
  -- Bug fix, not behind the flag. location_shares.sender_id cascades, so the
  -- people a guest invited lost the event when that guest deleted their
  -- account. They are now kept, with the host as the one who invited them.
  update location_shares ls
  set sender_id = l.created_by
  from locations l
  where l.id = ls.location_id
    and ls.sender_id = old.id
    and l.created_by is not null and l.created_by <> old.id
    and ls.recipient_id <> l.created_by;

  if not redesign_live() then
    return old;
  end if;

  -- The creator rules in restrict_creator_location_update would put
  -- created_by back; this is the account deletion they already step aside for.
  perform set_config('locastar.account_delete', 'on', true);

  for ev in
    select l.id, l.name from locations l
    where l.created_by = old.id and l.kind = 'activity' and l.visibility = 'private'
      and l.status = 'active' and l.cancelled_at is null
      and (l.expires_at is null or l.expires_at > now())
  loop
    select s.recipient_id into heir from location_shares s
    where s.location_id = ev.id and s.cohost = 'accepted'
    order by coalesce(s.cohost_since, s.created_at), s.created_at
    limit 1;

    if heir is not null then
      update locations set created_by = heir where id = ev.id;
      update location_shares set sender_id = heir
      where location_id = ev.id and sender_id = old.id and recipient_id <> heir;
      delete from location_shares where location_id = ev.id and recipient_id = heir;

      insert into notifications (user_id, type, payload)
      values (heir, 'event_handed_over', jsonb_build_object('location_id', ev.id, 'location_name', ev.name));
    else
      update locations set cancelled_at = now() where id = ev.id;

      -- The invitations go with the host's account, so the page cannot be
      -- opened; the notification says it all.
      insert into notifications (user_id, type, payload)
      select s.recipient_id, 'event_cancelled',
             jsonb_build_object('location_name', ev.name, 'private', true, 'host_left', true)
      from location_shares s where s.location_id = ev.id;
    end if;
  end loop;

  return old;
end;
$function$;

create trigger profiles_hand_over_private_events
  before delete on public.profiles
  for each row execute function public.hand_over_private_events();

revoke execute on function public.archive_event_credits() from public, anon, authenticated;
revoke execute on function public.purge_removed_lists() from public, anon, authenticated;
revoke execute on function public.notify_list_lost() from public, anon, authenticated;
revoke execute on function public.notify_event_changed() from public, anon, authenticated;
revoke execute on function public.notify_ban_suggestion_answered() from public, anon, authenticated;
revoke execute on function public.hand_over_private_events() from public, anon, authenticated;
