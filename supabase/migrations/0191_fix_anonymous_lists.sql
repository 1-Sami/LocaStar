-- Signed-out visitors could not read any list after 0187.
--
-- 0187 revoked SELECT on list_reports from anon (and gave authenticated a
-- column list), so that who moderated what stays with admins. But the lists
-- policy "moderators read reported lists" reads list_reports inline, and
-- Postgres checks table privileges for every table a query touches — policy
-- subqueries included — before it evaluates anything. is_moderator() being
-- false does not short-circuit that. So every anonymous select on lists failed
-- with "permission denied for table list_reports": the website's list pages
-- and /community answered 503 to everyone not signed in, from 2026-12-19 until
-- this migration (found 2026-12-25 while probing 0190). Signed-in users were
-- unaffected, which is why nobody noticed.
--
-- Places never broke because their equivalent policy goes through
-- moderator_may_see_location(), a SECURITY DEFINER function. Lists now do the
-- same. The function only ever answers true for moderators, so anon may run it.

create or replace function public.moderator_may_see_list(target uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select is_moderator() and exists (select 1 from list_reports where list_id = target);
$$;

alter policy "moderators read reported lists" on lists
  using ((select is_moderator()) and moderator_may_see_list(id));
