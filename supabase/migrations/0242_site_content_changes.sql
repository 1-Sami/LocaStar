-- When anything a stranger can see last changed, anywhere on the site, so the
-- website can decide whether an old copy of a page is safe to show while the
-- database is not answering (owner, 2027-01-01: "Something that is deleted,
-- hidden or made private, and a deleted account, must not come back during an
-- outage. If you are not sure, show the notice").
--
-- place_page_changes (0226) already says which place changed, but only for
-- place pages, only for twelve hours, and not for lists, organisations, a
-- reviewer's name or a deleted account, which appear on Home, Community,
-- category and town pages too. Working out which of those pages one change
-- touches would be a list that quietly goes out of date, so this is one time
-- for the whole site: an old copy is shown only if nothing at all changed
-- after it was drawn. Content changes are rare enough that this still leaves
-- most copies usable.
--
-- One row, moved by statement-level triggers. Profiles is the exception: its
-- language, theme and notification settings change without anything on a
-- page changing, so only the columns a page can show count there.
create table public.site_content_changes (
  id smallint primary key default 1 check (id = 1),
  changed_at timestamptz not null default now()
);
insert into public.site_content_changes (id, changed_at) values (1, now());

alter table public.site_content_changes enable row level security;
-- Read through page_changes_since() only; written only by the triggers.
revoke all on public.site_content_changes from anon, authenticated;
grant select, insert, update, delete on public.site_content_changes to service_role;

create or replace function public.note_site_content_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.site_content_changes set changed_at = now() where id = 1;
  return null;
end;
$$;
revoke all on function public.note_site_content_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'locations', 'location_categories', 'categories', 'location_redirects',
    'reviews', 'location_photos', 'review_photos', 'review_likes',
    'lists', 'list_items', 'list_likes',
    'organisations', 'organisation_members', 'organisation_review_replies',
    'weekly_picks', 'user_bans'
  ] loop
    execute format(
      'create trigger site_content_changed after insert or update or delete on public.%I
         for each statement execute function public.note_site_content_change()', t);
  end loop;
end;
$$;

-- A deleted account deletes its profile (and anonymises its reviews, which the
-- reviews trigger already catches).
create trigger site_content_changed after delete on public.profiles
  for each statement execute function public.note_site_content_change();
create trigger site_content_changed_update after update on public.profiles
  for each row
  when ((old.username, old.display_name, old.avatar_url, old.bio, old.role, old.contribution_count, old.featured_badges)
        is distinct from
        (new.username, new.display_name, new.avatar_url, new.bio, new.role, new.contribution_count, new.featured_badges))
  execute function public.note_site_content_change();

-- place_page_changes_since() and the site-wide time in one request, so the
-- Worker's once-a-minute question stays one question. The old function stays
-- for the Worker deployed before this one.
create or replace function public.page_changes_since(p_since timestamptz)
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'site', (select s.changed_at from public.site_content_changes s where s.id = 1),
    'places', coalesce((
      select json_agg(json_build_object('location_id', c.location_id, 'changed_at', c.changed_at) order by c.changed_at)
      from (
        select c.location_id, c.changed_at from public.place_page_changes c
        where c.changed_at > greatest(p_since, now() - interval '13 hours')
        order by c.changed_at
        limit 5000
      ) c
    ), '[]'::json)
  )
$$;
revoke all on function public.page_changes_since(timestamptz) from public;
grant execute on function public.page_changes_since(timestamptz) to anon, authenticated, service_role;
