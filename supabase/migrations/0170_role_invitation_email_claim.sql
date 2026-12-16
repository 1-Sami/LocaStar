-- Sending the Superuser invitation email exactly once.
--
-- 0169 gave the edge function a read-only lookup. Reading and then marking
-- "emailed" as two steps lets two quick clicks send two mails; claiming in one
-- UPDATE cannot. If the send then fails, the function hands the claim back so
-- a retry can send it — the same claim/release shape as notify-feedback.
--
-- Functions rather than table grants because, since 2026-10-30, a table
-- created in public gets no automatic grants — service_role included — and
-- this is narrower anyway: it can do exactly these two things.

drop function if exists public.role_invitation_for_email(uuid);

create or replace function public.claim_role_invitation_email(invitation uuid)
returns table(email text, inviter text, locale text)
language sql
security definer
set search_path = public, auth
as $$
  with claimed as (
    update role_invitations
    set emailed_at = now()
    where id = invitation and status = 'pending' and emailed_at is null
    returning user_id, invited_by
  )
  select u.email::text,
         coalesce(inv_by.username, inv_by.display_name, 'LocaStar'),
         coalesce(p.locale, 'en')
  from claimed c
  join auth.users u on u.id = c.user_id
  join profiles p on p.id = c.user_id
  left join profiles inv_by on inv_by.id = c.invited_by;
$$;

create or replace function public.release_role_invitation_email(invitation uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update role_invitations set emailed_at = null where id = invitation and status = 'pending';
$$;

revoke execute on function public.claim_role_invitation_email(uuid) from public, anon, authenticated;
revoke execute on function public.release_role_invitation_email(uuid) from public, anon, authenticated;
grant execute on function public.claim_role_invitation_email(uuid) to service_role;
grant execute on function public.release_role_invitation_email(uuid) to service_role;
