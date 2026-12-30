-- Which place pages changed recently, so the website can keep place pages for
-- twelve hours and still drop one the moment it changes (owner, 2026-12-30:
-- "yes, up to 12 hours. But when a place, review or photo is deleted, hidden
-- or made private, clear that page at once").
--
-- The Worker's page cache lives in each Cloudflare data centre separately and
-- nothing can empty them all from here. So every change is written down, and
-- a data centre about to serve a kept place page asks, at most once a minute,
-- what changed since it last asked (apps/web/src/middleware.ts). A page kept
-- before its place's latest change is thrown away and drawn again.
--
-- Any change counts, not only removals: a new review or photo shows at once
-- too, and listing every column that can hide something (a review's author
-- deleting their account blanks a name) would be a list that quietly goes
-- out of date. Changes to these four tables are rare enough for that.
create table public.place_page_changes (
  location_id uuid primary key,
  changed_at timestamptz not null default now()
);
create index place_page_changes_changed_at on public.place_page_changes (changed_at);

alter table public.place_page_changes enable row level security;
-- Read through place_page_changes_since() only; written only by the triggers.
revoke all on public.place_page_changes from anon, authenticated;
grant select, insert, update, delete on public.place_page_changes to service_role;

create or replace function public.note_place_page_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  loc uuid;
begin
  if tg_op = 'DELETE' then rec := old; else rec := new; end if;
  if tg_table_name = 'locations' then
    loc := rec.id;
  elsif tg_table_name in ('reviews', 'location_photos') then
    loc := rec.location_id;
  elsif tg_table_name = 'review_photos' then
    select r.location_id into loc from reviews r where r.id = rec.review_id;
  end if;
  if loc is not null then
    insert into place_page_changes (location_id, changed_at) values (loc, now())
    on conflict (location_id) do update set changed_at = excluded.changed_at;
  end if;
  return null;
end;
$$;

-- Nothing is kept longer than twelve hours, so older notes can go.
create or replace function public.prune_place_page_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from place_page_changes where changed_at < now() - interval '13 hours';
  return null;
end;
$$;

revoke all on function public.note_place_page_change() from public, anon, authenticated;
revoke all on function public.prune_place_page_changes() from public, anon, authenticated;

create trigger place_page_changed after update or delete on public.locations
  for each row execute function public.note_place_page_change();
create trigger place_page_changed after insert or update or delete on public.reviews
  for each row execute function public.note_place_page_change();
create trigger place_page_changed after insert or update or delete on public.location_photos
  for each row execute function public.note_place_page_change();
create trigger place_page_changed after insert or update or delete on public.review_photos
  for each row execute function public.note_place_page_change();
create trigger prune_place_page_changes after insert on public.place_page_changes
  for each statement execute function public.prune_place_page_changes();

-- Place ids only, no reason and no content: what changed is still decided by
-- RLS when the page is drawn again.
create or replace function public.place_page_changes_since(p_since timestamptz)
returns table (location_id uuid, changed_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.location_id, c.changed_at from place_page_changes c
  where c.changed_at > greatest(p_since, now() - interval '13 hours')
  order by c.changed_at
  limit 5000
$$;

revoke all on function public.place_page_changes_since(timestamptz) from public;
grant execute on function public.place_page_changes_since(timestamptz) to anon, authenticated, service_role;
