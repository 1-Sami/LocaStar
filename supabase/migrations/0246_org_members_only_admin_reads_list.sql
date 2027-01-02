-- Only an organisation's admin reads its member list; a staff member reads
-- only their own row (owner, 2027-01-02). The privacy policy says the admin
-- sees the staff's usernames and nobody else in the organisation sees more,
-- but 0183 let every member read every row: the dashboard never showed the
-- list to staff, a direct query did (found by the step 5 probe).
--
-- Nothing else reads organisation_members under the caller's rights: every
-- policy and function that consults it goes through SECURITY DEFINER helpers
-- (is_org_member, is_org_admin, org_may_manage, my_organisations), so this
-- cannot break another table's rule (checked: no policy or invoker function
-- names the table). Probe: admin 2 rows, staff 1 row (their own),
-- my_organisations still 1 for both, a staff member can still leave.
alter policy "organisation members see each other" on public.organisation_members
using (
  (select public.is_admin())
  or user_id = (select auth.uid())
  or public.is_org_admin(organisation_id)
);
