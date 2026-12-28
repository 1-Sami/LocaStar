-- What the nightly make-thumbnails job has to do (owner, 2026-12-29; see
-- packages/shared/src/thumbnails.ts):
--   missing: photos in the media bucket without their ".thumb.jpg" small copy
--            (uploaded from the website, from an app before the copies, or
--            where the app's own copy failed). A few per run.
--   orphan:  small copies whose photo is gone, so that deleting a photo
--            deletes its small copy too even when the deleter could not (the
--            storage rules let only the uploader delete their own files, and
--            the job made the copies of older photos).
-- Read-only: it lists names, the edge function does the work. Avatars have
-- no small copies. Service role only, since it reads every stored name.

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
   order by p.name
   limit greatest(p_limit, 0))
  union all
  select 'orphan', t.name from thumbs t
  where not exists (select 1 from photos p where p.thumb = t.name);
$function$;

revoke execute on function public.thumbnail_work(integer) from public, anon, authenticated;
grant execute on function public.thumbnail_work(integer) to service_role;
