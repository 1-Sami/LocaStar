-- A last check before any file is deleted (owner, 2026-12-29: "they may never
-- delete a photo that is still in use"). purge-removed-content asks this
-- about every path it is about to delete and leaves alone whatever comes
-- back, whatever expired_removed_content() said. A photo is in use when a
-- visible row on a live place or event still points at it:
--   a place photo not removed or hidden, on an active, uncancelled place;
--   a review photo not removed or hidden, on a visible review of one.
-- Small copies are checked by their photo's name. Service role only.

create or replace function public.media_paths_in_use(p_paths text[])
returns setof text
language sql
stable
security definer
set search_path to 'public'
as $function$
  select p from unnest(p_paths) as p
  where exists (
      select 1 from location_photos lp
      join locations l on l.id = lp.location_id
      where lp.storage_path in (p, regexp_replace(p, '\.thumb\.jpg$', '.jpg'))
        and lp.removed_at is null and lp.hidden_at is null
        and l.status = 'active' and l.cancelled_at is null
    )
    or exists (
      select 1 from review_photos rp
      join reviews r on r.id = rp.review_id
      join locations l on l.id = r.location_id
      where rp.storage_path in (p, regexp_replace(p, '\.thumb\.jpg$', '.jpg'))
        and rp.removed_at is null and rp.hidden_at is null
        and r.status = 'visible'
        and l.status = 'active' and l.cancelled_at is null
    );
$function$;

revoke execute on function public.media_paths_in_use(text[]) from public, anon, authenticated;
grant execute on function public.media_paths_in_use(text[]) to service_role;
