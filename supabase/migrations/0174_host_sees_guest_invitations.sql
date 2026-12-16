-- The host could not remove a guest that another guest had invited.
--
-- Found by the 0173 probe: the "host removes guests" DELETE policy matched,
-- yet nothing was deleted. A DELETE only reaches rows the caller can also
-- SELECT, and the read policy on location_shares is "sender or recipient" —
-- so a share sent by a guest was invisible to the host, and so undeletable.
--
-- THIS VERSION WAS BROKEN and was live for about a minute on 2026-12-16:
-- locations' read policy asks location_shares (the "shared with me" branch),
-- and this policy asks locations, so every read of either table failed with
-- "infinite recursion detected in policy". 0175 replaces it with a SECURITY
-- DEFINER helper that reads locations without going through its policy.
-- Kept as applied so the repo matches supabase_migrations.schema_migrations.

drop policy if exists "host sees guests" on public.location_shares;
create policy "host sees guests"
on public.location_shares
for select
to authenticated
using (
  exists (
    select 1 from locations l
    where l.id = location_shares.location_id
      and l.visibility = 'private'
      and l.created_by = (select auth.uid())
  )
);
