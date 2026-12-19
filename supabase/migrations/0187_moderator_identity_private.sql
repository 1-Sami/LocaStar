-- 0187: who moderated what is for admins only (owner, 2026-12-19)
--
-- "Only admin can see what a superuser has done. No other superusers or
-- regular users should be able to see the superusers' actions in any way."
--
-- The screens already said "a moderator", but the rows did not. Anyone could
-- ask the API for them directly:
--   - a reporter could read resolved_by on their own report;
--   - a warned or banned person could read issued_by (and reviewed_by) on
--     their own warning or ban;
--   - every Superuser could read all three on every report, warning and ban,
--     and People & bans printed "by {name}" beside every ban.
--
-- So the who-columns lose their SELECT grant for anon and authenticated, and
-- every other column keeps it. Writing them is unchanged: the policies that
-- check issued_by = auth.uid() on insert still run, and column privileges are
-- not checked inside a policy. moderation_actions (the log) was already
-- admin-or-yourself and is not touched.
--
-- Admins see names through ban_issuers() below; a Superuser learns only which
-- bans were their own, so People & bans can say "by you" or "by a moderator".
--
-- Old app installs that still select issued_by get an error on those reads
-- and show no ban or warning notice; the database still enforces both.

revoke select on public.location_reports from anon, authenticated;
grant select (id, location_id, reporter_id, reason, details, status, resolved_at, created_at,
              resolution_action, resolution_note, location_photo_id, from_block)
  on public.location_reports to authenticated;

revoke select on public.review_reports from anon, authenticated;
grant select (id, review_id, reporter_id, reason, details, status, resolved_at, created_at,
              resolution_action, resolution_note, review_photo_id, from_block)
  on public.review_reports to authenticated;

revoke select on public.list_reports from anon, authenticated;
grant select (id, list_id, reporter_id, reason, details, status, resolution_action,
              resolution_note, resolved_at, created_at, from_block)
  on public.list_reports to authenticated;

revoke select on public.user_bans from anon, authenticated;
grant select (id, user_id, reason, expires_at, status, reviewed_at, review_note, created_at)
  on public.user_bans to authenticated;

revoke select on public.user_warnings from anon, authenticated;
grant select (id, user_id, reason, target_type, target_id, acknowledged_at, created_at)
  on public.user_warnings to authenticated;

-- Who issued each ban: the name for an admin, only "was it you" for a
-- Superuser, nothing for anyone else.
create or replace function public.ban_issuers(p_ids uuid[])
returns table (ban_id uuid, issued_by_me boolean, issued_by_name text)
language sql
stable
security definer
set search_path = public
as $$
  select b.id,
         b.issued_by is not distinct from auth.uid(),
         case when is_admin() then coalesce(p.username, p.display_name) end
  from user_bans b
  left join profiles p on p.id = b.issued_by
  where is_moderator()
    and b.id = any(p_ids[1:500]);
$$;

revoke execute on function public.ban_issuers(uuid[]) from public, anon;
grant execute on function public.ban_issuers(uuid[]) to authenticated;
