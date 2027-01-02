-- A reported or removed photo is hidden everywhere at once (owner,
-- 2027-01-02: "a reported photo must be hidden everywhere at once: category,
-- municipality, search, Home, lists, organisation pages and the saved
-- copies. Check the app too").
--
-- Reporting a photo sets hidden_at (hold_reported_photo); removing one sets
-- removed_at. Until now the SELECT policies only asked whether the place (or
-- review) was visible, so the stamps were honoured only by the queries that
-- remembered to filter them: the place page and the gallery did, while about
-- a dozen thumbnail queries on the website and in the app, nearby_locations,
-- nearby_locations_brief and possible_duplicates did not. No photo was hidden
-- when this was found, so nothing had leaked.
--
-- Now the rule itself says it: a hidden or removed photo is readable only by
-- moderators (the reports queue and undoing a removal), and by the person
-- who took it, so they can still see and delete their own photo while it is
-- looked at. Every query, in both products, follows without being changed.
-- Tested with a self-rolling-back probe: a hidden photo on a real place was
-- invisible to anon and another user, directly and through
-- nearby_locations_brief, visible to its uploader and a moderator, and
-- visible to anon again once unhidden.
alter policy "location photos are publicly readable" on public.location_photos
using (
  ((select public.is_moderator()) and public.moderator_may_see_location(location_id))
  or (
    public.can_view_location(location_id)
    and ((hidden_at is null and removed_at is null) or user_id = (select auth.uid()))
  )
);

-- review_photos has no uploader column: the review's author is the uploader.
alter policy "review photos are publicly readable" on public.review_photos
using (
  ((select public.is_moderator()) and exists (
    select 1 from public.reviews r
    where r.id = review_photos.review_id and public.moderator_may_see_location(r.location_id)
  ))
  or exists (
    select 1 from public.reviews r
    where r.id = review_photos.review_id
      and r.status = 'visible'::public.review_status
      and (public.can_view_location(r.location_id) or r.user_id = (select auth.uid()))
      and ((review_photos.hidden_at is null and review_photos.removed_at is null) or r.user_id = (select auth.uid()))
  )
);
