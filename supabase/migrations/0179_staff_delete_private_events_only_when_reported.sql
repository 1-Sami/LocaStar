-- Same rule as 0178, for the last staff branches that still ignored privacy.
--
-- "admins delete locations" was a bare is_admin(): an admin invited to someone's
-- private event as a guest could delete the whole event. The review policies had
-- the same shape — a superuser guest could edit someone's review on a private
-- event, an admin guest could delete it, and any moderator guest could delete
-- its photos. Staff may now act on a private event only once it has been
-- reported, exactly as moderator_may_see_location() already decides for photos.
-- The host keeps "creator deletes own private activity"; authors keep their own
-- reviews and review photos.
--
-- alter policy, not drop + create, for the same reason as 0178: the Supabase
-- connector asks for a manual confirmation on anything containing DROP, and
-- that box went unseen for hours on 2026-12-17. (These policy names contain
-- the word "delete", so this one still raises it once.)

alter policy "admins delete locations" on public.locations
  using (
    is_admin()
    and (visibility = 'public' or id in (select reported_location_ids()))
  );

alter policy "users delete own reviews" on public.reviews
  using (
    user_id = auth.uid()
    or (is_admin() and moderator_may_see_location(location_id))
  );

alter policy "users edit own reviews" on public.reviews
  using (
    (user_id = auth.uid() and not is_banned())
    or moderator_may_see_location(location_id)
  )
  with check (
    (user_id = auth.uid() and not is_banned())
    or moderator_may_see_location(location_id)
  );

alter policy "review authors delete review photos" on public.review_photos
  using (
    exists (
      select 1 from reviews r
      where r.id = review_photos.review_id
        and (r.user_id = auth.uid() or moderator_may_see_location(r.location_id))
    )
  );
