-- Every name changed in bulk, so each rename can be undone (owner,
-- 2026-12-30: "save the old names so everything can be undone"). One row per
-- place per batch; undo by setting locations.name back to old_name where
-- name still equals new_name. Bookkeeping only: nobody outside the database
-- reads it, as with location_city_corrections (0133).
create table public.location_name_renames (
  location_id uuid not null,
  batch text not null,
  old_name text not null,
  new_name text not null,
  renamed_at timestamptz not null default now(),
  primary key (location_id, batch)
);

alter table public.location_name_renames enable row level security;
revoke all on public.location_name_renames from anon, authenticated;
grant select, insert, update, delete on public.location_name_renames to service_role;
