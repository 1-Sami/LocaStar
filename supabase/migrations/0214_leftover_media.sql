-- Files nothing points at any more (owner, 2026-12-29: "If files are left
-- behind, let the nightly job find them").
--
-- Deleting a row is easy; deleting its file is not always possible for the
-- person doing it. The storage rules let only the uploader delete a file, so
-- these all leave files behind today:
--   - deleting your own review in the app (it deletes the row only);
--   - deleting an account (the profile picture stays);
--   - a moderator deleting someone else's photo, an admin deleting a place,
--     a host deleting a private event with a co-host's photos.
-- Nothing pointed at those files, so nothing would ever have deleted them.
--
-- A file is left over when it is a photo or profile picture (not a small
-- copy: make-thumbnails sweeps those), at least a day old, and no row
-- anywhere names it: not a place or event photo, not a review photo, not a
-- profile picture, in any state. A row in the trash still names its file, so
-- those wait for purge-removed-content's 30 days as before. The day is there
-- because the app saves the file a moment before the row; a brand-new upload
-- is not left over.
--
-- purge-removed-content deletes what this returns, with its 20-file stop.

create or replace function public.leftover_media()
returns table(name text)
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
    and not exists (select 1 from location_photos lp where lp.storage_path = o.name)
    and not exists (select 1 from review_photos rp where rp.storage_path = o.name)
    and not exists (
      select 1 from profiles p
      where p.avatar_url is not null
        and split_part(p.avatar_url, '?', 1) like '%/media/' || o.name
    )
  order by o.name;
$function$;

revoke execute on function public.leftover_media() from public, anon, authenticated;
grant execute on function public.leftover_media() to service_role;

-- make-thumbnails no longer makes small copies of left-over files: a photo
-- gets one only while a row names it.
create or replace function public.thumbnail_work(p_limit integer default 3)
returns table(kind text, name text)
language sql
stable
security definer
set search_path to 'public', 'storage'
as $function$
  with photos as (
    select o.name, regexp_replace(o.name, '\.[A-Za-z0-9]+$', '') || '.thumb.jpg' as thumb
    from storage.objects o
    where o.bucket_id = 'media' and o.name not like 'avatars/%' and o.name not like '%.thumb.jpg'
  ), thumbs as (
    select o.name from storage.objects o
    where o.bucket_id = 'media' and o.name like '%.thumb.jpg'
  )
  (select 'missing', p.name from photos p
   where not exists (select 1 from thumbs t where t.name = p.thumb)
     and (exists (select 1 from location_photos lp where lp.storage_path = p.name)
          or exists (select 1 from review_photos rp where rp.storage_path = p.name))
   order by p.name
   limit greatest(p_limit, 0))
  union all
  select 'orphan', t.name from thumbs t
  where not exists (select 1 from photos p where p.thumb = t.name);
$function$;

revoke execute on function public.thumbnail_work(integer) from public, anon, authenticated;
grant execute on function public.thumbnail_work(integer) to service_role;
