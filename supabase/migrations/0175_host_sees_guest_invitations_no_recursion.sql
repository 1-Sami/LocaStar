-- 0174's policy, without the recursion.
--
-- Any location_shares policy that reads locations directly loops: locations'
-- own read policy reads location_shares. is_private_event_host() is SECURITY
-- DEFINER, so its read of locations skips RLS and the cycle never starts. The
-- DELETE policy from 0173 had the same shape (it only escaped because DELETE
-- policies are not consulted on reads), so it moves to the helper too.
--
-- Probed after: a guest, the host, an outsider and anon all read normally;
-- the host sees and removes a guest's invitee and their notification goes.

create or replace function public.is_private_event_host(loc uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from locations l
    where l.id = loc and l.visibility = 'private' and l.created_by = auth.uid()
  );
$$;
revoke execute on function public.is_private_event_host(uuid) from public, anon;
grant execute on function public.is_private_event_host(uuid) to authenticated;

drop policy if exists "host sees guests" on public.location_shares;
create policy "host sees guests"
on public.location_shares
for select
to authenticated
using (is_private_event_host(location_id));

drop policy if exists "host removes guests" on public.location_shares;
create policy "host removes guests"
on public.location_shares
for delete
to authenticated
using (is_private_event_host(location_id));
