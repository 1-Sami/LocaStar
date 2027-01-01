-- Only a real change moves the site-wide time (0242). Owner, 2027-01-01:
-- page views, likes and the nightly jobs must not move it when nothing
-- visible changed, or every saved copy looks too old and an outage shows
-- only the notice.
--
-- 0242's triggers were statement-level, and a statement fires its trigger
-- even when it touches no rows: retire_expired_activities() runs every hour
-- and moved the time at 18:00 on its first day without changing anything.
-- Row-level now, updates only when the row really differs, and the time is
-- written once per transaction rather than once per row.
--
-- Likes are out: a like count hides nothing. Page views were never in
-- (location_daily_stats has no trigger).
create or replace function public.note_site_content_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.site_content_changes set changed_at = now() where id = 1 and changed_at < now();
  return null;
end;
$$;

drop trigger site_content_changed on public.review_likes;
drop trigger site_content_changed on public.list_likes;

do $$
declare t text;
begin
  foreach t in array array[
    'locations', 'location_categories', 'categories', 'location_redirects',
    'reviews', 'location_photos', 'review_photos',
    'lists', 'list_items',
    'organisations', 'organisation_members', 'organisation_review_replies',
    'weekly_picks', 'user_bans'
  ] loop
    execute format(
      'create or replace trigger site_content_changed after insert or delete on public.%I
         for each row execute function public.note_site_content_change()', t);
    execute format(
      'create trigger site_content_changed_update after update on public.%I
         for each row when (old.* is distinct from new.*)
         execute function public.note_site_content_change()', t);
  end loop;
end;
$$;

-- profiles keeps 0242's column-limited update trigger.
create or replace trigger site_content_changed after delete on public.profiles
  for each row execute function public.note_site_content_change();
