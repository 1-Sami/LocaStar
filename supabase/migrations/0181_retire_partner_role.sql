-- Retire the partner role (owner, 2026-12-18).
--
-- A partner could edit ANY public place (0143-0146). Nobody ever held the role,
-- and it is the opposite of what organisation accounts are meant to be: an
-- organisation edits only the places it has been verified to own, never a
-- place merely because it is in its kommun. Leaving a dormant "edit anything"
-- role around for someone to hand out by mistake is the risk being removed.
--
-- Retired rather than deleted from the user_role enum: Postgres cannot drop an
-- enum label in place, and rebuilding the type means rewriting every function
-- and policy that mentions it — far more risk than a label nobody can hold.
-- Instead:
--   * the policies stop asking is_partner() at all;
--   * is_partner() answers false, for the one caller left
--     (restrict_creator_location_update, not rewritten here);
--   * a check constraint makes the role impossible to assign.

alter policy "location owners tag their own locations" on public.location_categories
  using (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and exists (
      select 1 from locations l
      where l.id = location_categories.location_id
        and (l.created_by = auth.uid()
             or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))))
  )
  with check (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and exists (
      select 1 from locations l
      where l.id = location_categories.location_id
        and (l.created_by = auth.uid()
             or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))))
  );

alter policy "location owners remove their own tags" on public.location_categories
  using (
    moderator_may_see_location(location_id)
    or ((not is_banned()) and exists (
      select 1 from locations l
      where l.id = location_categories.location_id
        and (l.created_by = auth.uid()
             or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))))
  );

alter policy "authenticated users add location photos" on public.location_photos
  with check (
    auth.uid() = user_id
    and not is_banned()
    and (moderator_may_see_location(location_id)
         or exists (
           select 1 from locations l
           where l.id = location_photos.location_id
             and (l.created_by = auth.uid()
                  or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))))
  );

alter policy "owners and moderators order photos" on public.location_photos
  using (
    moderator_may_see_location(location_id)
    or exists (
      select 1 from locations l
      where l.id = location_photos.location_id
        and l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')
  )
  with check (
    moderator_may_see_location(location_id)
    or exists (
      select 1 from locations l
      where l.id = location_photos.location_id
        and l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public')
  );

alter policy "moderator, partner or verified owner edit location" on public.locations
  rename to "moderator or verified owner edit location";

alter policy "moderator or verified owner edit location" on public.locations
  using (
    (is_moderator() and (visibility = 'public' or id in (select reported_location_ids())))
    or ((not is_banned()) and visibility = 'public' and claimed_by = auth.uid() and is_verified = true)
  )
  with check (
    (is_moderator() and (visibility = 'public' or id in (select reported_location_ids())))
    or ((not is_banned()) and visibility = 'public' and claimed_by = auth.uid() and is_verified = true)
  );

create or replace function public.is_partner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Retired in 0181; kept only because restrict_creator_location_update
  -- still calls it. Nobody can hold the role (see the constraint below).
  select false;
$$;

alter table public.profiles
  add constraint profiles_role_not_partner check (role <> 'partner');
