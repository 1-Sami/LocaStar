-- Two changes the delete-account page rewrite (2026-12-28) turned up.
--
-- 1. Deleting a photo you put on a place yourself (owner, 2026-12-28).
--    Until now only staff and the place's organisation could take a place
--    photo down, so the delete-account page's "remove photos you uploaded" was
--    true only for review photos. The uploader may now remove their own,
--    through the same soft removal everyone else uses: it goes to the 30-day
--    trash, and the points for it go with it, since the badge count only reads
--    photos that are not removed. Removing only; putting one back stays with
--    staff. log_photo_removal already skips a person removing their own photo,
--    so it does not show up in the moderation log.
--
-- 2. list_reports pointed at profiles with NO ACTION, unlike the other two
--    report tables (SET NULL). Anyone who had ever reported a list, or handled
--    a list report, could not delete their account: the delete failed on the
--    foreign key. Proven with a rollback probe; no list had been reported yet,
--    so nobody hit it.

create or replace function public.set_photo_removed(p_location_photo_id uuid DEFAULT NULL::uuid, p_review_photo_id uuid DEFAULT NULL::uuid, p_removed boolean DEFAULT true)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  stamp timestamptz := case when p_removed then now() else null end;
begin
  if p_location_photo_id is not null then
    if not exists (
      select 1 from location_photos p
      where p.id = p_location_photo_id
        and ((is_moderator() and moderator_may_see_location(p.location_id))
             or (not is_banned() and manages_location(p.location_id))
             or (p_removed and not is_banned() and p.user_id = auth.uid()))
    ) then
      raise exception 'Not allowed';
    end if;
    update location_photos
       set removed_at = stamp, hidden_at = null
     where id = p_location_photo_id;
  end if;
  if p_review_photo_id is not null then
    if not is_moderator() or not exists (
      select 1 from review_photos rp
      join reviews r on r.id = rp.review_id
      where rp.id = p_review_photo_id and moderator_may_see_location(r.location_id)
    ) then
      raise exception 'Not allowed';
    end if;
    update review_photos
       set removed_at = stamp, hidden_at = null
     where id = p_review_photo_id;
  end if;
end;
$function$;

-- reporter_id was also NOT NULL, which SET NULL needs lifted. The insert
-- policy still requires reporter_id = auth.uid(), so a new report always has one.
alter table public.list_reports
  alter column reporter_id drop not null,
  drop constraint list_reports_reporter_id_fkey,
  add constraint list_reports_reporter_id_fkey
    foreign key (reporter_id) references public.profiles(id) on delete set null,
  drop constraint list_reports_resolved_by_fkey,
  add constraint list_reports_resolved_by_fkey
    foreign key (resolved_by) references public.profiles(id) on delete set null;
