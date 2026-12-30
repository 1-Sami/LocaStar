-- Where an old place address leads once that place is gone because it was a
-- copy of another (owner, 2026-12-30: "old addresses go to the one we keep").
-- The website reads it when /location/<id> finds nothing and answers with a
-- permanent redirect, so links and Google keep working after the copy is
-- purged from the trash. No foreign keys: the old row is purged on purpose,
-- and if the kept one ever goes too the page simply finds nothing.
create table public.location_redirects (
  from_id uuid primary key,
  to_id uuid not null,
  reason text not null default 'duplicate',
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);

alter table public.location_redirects enable row level security;

create policy "Anyone can read place redirects"
  on public.location_redirects for select
  to anon, authenticated
  using (true);

-- Read-only for the website; written by migrations and admins' SQL only.
grant select on public.location_redirects to anon, authenticated;
grant select, insert, update, delete on public.location_redirects to service_role;
