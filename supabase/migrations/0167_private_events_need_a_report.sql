-- A private event is hidden from moderators until somebody reports it.
--
-- Agreed with the owner on 2026-12-09: Superusers and Admins exist to keep the
-- public map clean, not to read what people organise among themselves. Until
-- now every read rule on events carried a bare is_moderator() (or is_admin())
-- branch, so a moderator saw every private event, with its photos and reviews.
-- That was not only reachable by ID: nearby_locations is SECURITY INVOKER, so
-- a Superuser's own app listed other people's private events in search and on
-- the home screen. Proven on 2026-12-16 with a probe as the owner's Superuser
-- account, which got the owner's Admin account's private "Test website" back.
--
-- What replaces it: a moderator sees a private event once there is a report
-- against it — the event itself, one of its photos, one of its reviews, or a
-- photo on a review (photo reports live in location_reports.location_photo_id
-- and review_reports.review_photo_id, so the two tables cover all four). Any
-- report, open or closed: a closed report is still the history a moderator
-- needs to look back at. The report is the way in, through the existing queue.
--
-- Unchanged on purpose:
--   * everything public, including removed and hidden content — moderation
--     needs it, and none of it is anyone's private business;
--   * the creator, and the people an event was shared with;
--   * a moderator's own private events and their own reviews.
--
-- Reporting needed no change: location_reports and review_reports accept any
-- signed-in, unbanned reporter for any row, and both the app's ⋯ menu and the
-- website's "Report it" link are offered on every event, private ones included.

/*
 * Every location with a report against it or its content.
 *
 * Answers nothing to anyone but a moderator, because "which private events
 * have been reported" is itself private. Used as an uncorrelated IN, so it is
 * evaluated once per query and hashed — never once per row.
 */
create or replace function public.reported_location_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select lr.location_id
  from location_reports lr
  where is_moderator()
  union
  select r.location_id
  from review_reports rr
  join reviews r on r.id = rr.review_id
  where is_moderator();
$$;

/* A moderator may see this location: it is public, or it has been reported. */
create or replace function public.moderator_may_see_location(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select is_moderator() and exists (
    select 1
    from locations l
    where l.id = target
      and (l.visibility = 'public' or l.id in (select reported_location_ids()))
  );
$$;

-- Both answer false or nothing for anyone who is not a moderator, so EXECUTE
-- stays with anon and authenticated: the read policies below call them for
-- every visitor, and a policy cannot call a function its caller may not run.

drop policy "locations are readable based on visibility" on public.locations;
create policy "locations are readable based on visibility" on public.locations
  for select using (
    created_by = (select auth.uid())
    or (
      (select is_moderator())
      and (visibility = 'public' or id in (select reported_location_ids()))
    )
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
  );

-- The (select is_moderator()) in front is evaluated once per query, so for
-- everyone who is not a moderator the per-row helper never runs at all.
drop policy "location photos are publicly readable" on public.location_photos;
create policy "location photos are publicly readable" on public.location_photos
  for select using (
    ((select is_moderator()) and moderator_may_see_location(location_id))
    or can_view_location(location_id)
  );

drop policy "visible reviews are publicly readable" on public.reviews;
create policy "visible reviews are publicly readable" on public.reviews
  for select using (
    ((select is_moderator()) and moderator_may_see_location(location_id))
    or user_id = auth.uid()
    or (status = 'visible' and can_view_location(location_id))
  );

drop policy "review photos are publicly readable" on public.review_photos;
create policy "review photos are publicly readable" on public.review_photos
  for select using (
    (
      (select is_moderator())
      and exists (
        select 1 from reviews r
        where r.id = review_photos.review_id and moderator_may_see_location(r.location_id)
      )
    )
    or exists (
      select 1 from reviews r
      where r.id = review_photos.review_id
        and r.status = 'visible'
        and (can_view_location(r.location_id) or r.user_id = auth.uid())
    )
  );

-- can_view_location had the same hole one level down, for Admins only.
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
      )
  );
$$;
