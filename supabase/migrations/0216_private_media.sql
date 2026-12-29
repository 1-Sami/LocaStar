-- Private photos (owner, 2026-12-29). Photos on private events, hidden
-- photos, and photos in the trash leave the public "media" bucket for a
-- private one, where a file opens only through a link the server signs, and
-- a signed link stops working after an hour.
--
-- How a row says where its file is: storage_path gets "private:" in front
-- while the file sits in media-private. The file itself keeps its name. That
-- one mark is the whole design:
--   * every RPC and select that already returns storage_path carries it, so
--     nothing that lists photos had to change shape;
--   * the app and the website see the mark and ask for a signed link
--     (packages/shared/src/media.ts);
--   * an old app builds its usual public address, which answers 404 — a
--     blank box, on private events only, which is what the plan accepted.
--
-- The files are moved by the move-private-media edge function. It does
-- nothing while the private_media flag is off, and the flag starts off: the
-- app and website that can read private photos ship first, the old files are
-- moved last, and only after the owner says so.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select 'media-private', 'media-private', false, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'media'
on conflict (id) do nothing;

insert into public.app_flags (flag, enabled, note)
values ('private_media', false,
        'Moves private-event, hidden and trashed photos into the private bucket (0216). Off until the owner says yes.')
on conflict (flag) do nothing;

-- Read by the app and website before an upload: while the move is off, a new
-- private-event photo goes to the public bucket like every other, so nothing
-- changes for anyone until the switch.
create or replace function public.private_media_live()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((select enabled from public.app_flags where flag = 'private_media'), false);
$function$;

grant execute on function public.private_media_live() to anon, authenticated, service_role;

-- Who may open a file in media-private. Asked by the storage policy below for
-- every signed link, with the file's own name.
--   the person who uploaded it (a review photo: the review's author);
--   staff, where they may see the place at all (public, or reported);
--   anyone the place is shown to — host, co-hosts, current guests — but only
--   while the photo, its review and the place are neither hidden nor removed.
-- A guest who is removed loses their location_shares row, so can_view_location
-- turns false and they get no new link; one they already hold runs out within
-- the hour.
create or replace function public.private_media_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
      select 1
      from public.location_photos p
      join public.locations l on l.id = p.location_id
      where p.storage_path = 'private:' || p_name
        and (
          p.user_id = auth.uid()
          or public.moderator_may_see_location(p.location_id)
          or (p.hidden_at is null and p.removed_at is null and l.removed_at is null
              and public.can_view_location(p.location_id))
        )
    )
    or exists (
      select 1
      from public.review_photos p
      join public.reviews r on r.id = p.review_id
      join public.locations l on l.id = r.location_id
      where p.storage_path = 'private:' || p_name
        and (
          r.user_id = auth.uid()
          or public.moderator_may_see_location(r.location_id)
          or (p.hidden_at is null and p.removed_at is null and r.removed_at is null
              and r.status = 'visible' and l.removed_at is null
              and public.can_view_location(r.location_id))
        )
    );
$function$;

revoke execute on function public.private_media_readable(text) from public, anon;
grant execute on function public.private_media_readable(text) to authenticated, service_role;

-- Storage rules for the private bucket. Only signed-in people, and only
-- through the function above — except their own upload, which they must be
-- able to read back the moment it lands (an upload's RETURNING needs SELECT;
-- see the storage-uploads outage fixed in 0055) before any row names it.
create policy "private media: who may see the photo"
  on storage.objects for select to authenticated
  using (bucket_id = 'media-private'
         and (owner = (select auth.uid()) or public.private_media_readable(name)));

create policy "private media: upload a private event photo"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'media-private' and name like 'locations/%' and not public.is_banned());

create policy "private media: replace own upload"
  on storage.objects for update to authenticated
  using (bucket_id = 'media-private' and owner = (select auth.uid()))
  with check (bucket_id = 'media-private' and owner = (select auth.uid()));

create policy "private media: remove own upload"
  on storage.objects for delete to authenticated
  using (bucket_id = 'media-private' and owner = (select auth.uid()));

-- What the mover has to do: every photo whose file is in the wrong bucket.
-- A photo belongs in the private bucket when it is hidden or removed, when
-- its review is removed or not visible, or when its place is removed or a
-- private event. Restoring any of those makes it belong in public again, and
-- the mover takes it back — that is how a restored photo works everywhere.
-- p_all_public is the way back: every private photo returns to public.
create or replace function public.private_media_work(p_all_public boolean default false)
returns table (kind text, row_id uuid, storage_path text, to_private boolean)
language sql
stable
security definer
set search_path = ''
as $function$
  with wanted as (
    select 'location_photo'::text as kind, p.id, p.storage_path,
           (p.hidden_at is not null or p.removed_at is not null
            or l.removed_at is not null or l.visibility = 'private') as private_now
    from public.location_photos p
    join public.locations l on l.id = p.location_id
    union all
    select 'review_photo', p.id, p.storage_path,
           (p.hidden_at is not null or p.removed_at is not null
            or r.removed_at is not null or r.status <> 'visible'
            or l.removed_at is not null or l.visibility = 'private')
    from public.review_photos p
    join public.reviews r on r.id = p.review_id
    join public.locations l on l.id = r.location_id
  )
  select w.kind, w.id, w.storage_path, (w.private_now and not p_all_public)
  from wanted w
  where (w.private_now and not p_all_public) <> (w.storage_path like 'private:%')
  order by w.kind, w.id;
$function$;

revoke execute on function public.private_media_work(boolean) from public, anon, authenticated;
grant execute on function public.private_media_work(boolean) to service_role;

-- Left-over files, now in both buckets. A private one comes back as
-- "private:<name>" so the trash job knows which bucket to delete it from.
-- A file counts as named when a row names it in either form: the mover moves
-- the file first and renames the row a moment later, and a nightly run in
-- between must not take that file for a left-over. Small copies in the
-- private bucket whose photo is gone are left-overs too (in the public
-- bucket make-thumbnails sweeps those).
create or replace function public.leftover_media()
returns table (name text)
language sql
stable
security definer
set search_path to 'public', 'storage'
as $function$
  select o.name
  from storage.objects o
  where o.bucket_id = 'media'
    and o.name not like '%.thumb.jpg'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from location_photos lp where lp.storage_path in (o.name, 'private:' || o.name))
    and not exists (select 1 from review_photos rp where rp.storage_path in (o.name, 'private:' || o.name))
    and not exists (
      select 1 from profiles p
      where p.avatar_url is not null
        and split_part(p.avatar_url, '?', 1) like '%/media/' || o.name
    )
  union all
  select 'private:' || o.name
  from storage.objects o
  where o.bucket_id = 'media-private'
    and o.created_at < now() - interval '1 day'
    and case
          when o.name like '%.thumb.jpg' then not exists (
            select 1 from storage.objects o2
            where o2.bucket_id = 'media-private'
              and o2.name not like '%.thumb.jpg'
              and regexp_replace(o2.name, '\.[A-Za-z0-9]+$', '') || '.thumb.jpg' = o.name)
          else not exists (select 1 from location_photos lp where lp.storage_path in (o.name, 'private:' || o.name))
           and not exists (select 1 from review_photos rp where rp.storage_path in (o.name, 'private:' || o.name))
        end
  order by 1;
$function$;

-- The monthly backup (tools/backup.ps1) reaches the private bucket through
-- the backup-private-media edge function. The script holds only the database
-- password, so it proves itself by writing a one-time token here; the
-- function takes the token out again and answers with signed links. Nobody
-- but the database owner and the service role can touch this table.
create table if not exists public.backup_tokens (
  token text primary key,
  created_at timestamptz not null default now()
);
alter table public.backup_tokens enable row level security;
revoke all on public.backup_tokens from anon, authenticated;
grant select, insert, delete on public.backup_tokens to service_role;

create or replace function public.private_media_names()
returns setof text
language sql
stable
security definer
set search_path = ''
as $function$
  select o.name from storage.objects o where o.bucket_id = 'media-private' order by o.name;
$function$;

revoke execute on function public.private_media_names() from public, anon, authenticated;
grant execute on function public.private_media_names() to service_role;
