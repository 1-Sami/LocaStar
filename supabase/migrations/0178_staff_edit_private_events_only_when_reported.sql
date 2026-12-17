-- A superuser invited to someone's private event could edit it.
--
-- Found by the owner on 2026-12-17: sadek2 (a superuser since December) was an
-- ordinary guest on Sam01's private "Test website" and got the Edit button,
-- and the database agreed. Every edit rule had a bare is_moderator() /
-- is_partner() branch: "may edit any place". 0167 stopped moderators *seeing*
-- other people's private events until reported, but an invited moderator can
-- see the event as a guest, and the edit rules never asked whether the place
-- was private.
--
-- Now the same line as 0167, for writing:
--   * a moderator (superuser/admin) acts on a private event only once it, or a
--     photo or review on it, has been reported: moderator_may_see_location();
--   * a partner or verified owner never touches a private event: they correct
--     facts about public places, and a private event is nobody's public place;
--   * the host, and co-hosts, are untouched (their own policies, 0176).
-- Public places are exactly as before.
--
-- alter policy rather than drop and create: the same rule, changed in place,
-- and the Supabase connector asks for a confirmation on any SQL containing a
-- DROP, which stalled this migration for three hours unseen.

-- Whether a place is public. SECURITY DEFINER so policies on photo and
-- category tables can ask without reading locations inline — the inline read
-- is what looped in 0174.
create or replace function public.location_is_public(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from locations where id = target and visibility = 'public');
$$;
revoke all on function public.location_is_public(uuid) from public;
grant execute on function public.location_is_public(uuid) to anon, authenticated, service_role;

-- locations
alter policy "moderator, partner or verified owner edit location"
  on public.locations
  using (
    (is_moderator() and (visibility = 'public' or id in (select reported_location_ids())))
    or (
      not is_banned() and visibility = 'public'
      and (is_partner() or (claimed_by = auth.uid() and is_verified = true))
    )
  )
  with check (
    (is_moderator() and (visibility = 'public' or id in (select reported_location_ids())))
    or (
      not is_banned() and visibility = 'public'
      and (is_partner() or (claimed_by = auth.uid() and is_verified = true))
    )
  );

-- location_categories
alter policy "location owners tag their own locations"
  on public.location_categories
  using (
    moderator_may_see_location(location_id)
    or (not is_banned() and (
      (is_partner() and location_is_public(location_id))
      or exists (
        select 1 from locations l
        where l.id = location_categories.location_id
          and (l.created_by = auth.uid() or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))
      )
    ))
  )
  with check (
    moderator_may_see_location(location_id)
    or (not is_banned() and (
      (is_partner() and location_is_public(location_id))
      or exists (
        select 1 from locations l
        where l.id = location_categories.location_id
          and (l.created_by = auth.uid() or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))
      )
    ))
  );

alter policy "location owners remove their own tags"
  on public.location_categories
  using (
    moderator_may_see_location(location_id)
    or (not is_banned() and (
      (is_partner() and location_is_public(location_id))
      or exists (
        select 1 from locations l
        where l.id = location_categories.location_id
          and (l.created_by = auth.uid() or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))
      )
    ))
  );

-- location_photos
alter policy "authenticated users add location photos"
  on public.location_photos
  with check (
    auth.uid() = user_id and not is_banned()
    and (
      moderator_may_see_location(location_id)
      or (is_partner() and location_is_public(location_id))
      or exists (
        select 1 from locations l
        where l.id = location_photos.location_id
          and (l.created_by = auth.uid() or (l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'))
      )
    )
  );

alter policy "owners and moderators order photos"
  on public.location_photos
  using (
    moderator_may_see_location(location_id)
    or (is_partner() and location_is_public(location_id))
    or exists (
      select 1 from locations l
      where l.id = location_photos.location_id
        and l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'
    )
  )
  with check (
    moderator_may_see_location(location_id)
    or (is_partner() and location_is_public(location_id))
    or exists (
      select 1 from locations l
      where l.id = location_photos.location_id
        and l.claimed_by = auth.uid() and l.is_verified and l.visibility = 'public'
    )
  );

alter policy "users manage own location photos"
  on public.location_photos
  using (auth.uid() = user_id or moderator_may_see_location(location_id));

-- The moderator Remove button goes through this function, which runs as its
-- owner and so skips every policy above. Same rule, asked here.
create or replace function public.set_photo_removed(p_location_photo_id uuid DEFAULT NULL::uuid, p_review_photo_id uuid DEFAULT NULL::uuid, p_removed boolean DEFAULT true)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  stamp timestamptz := case when p_removed then now() else null end;
begin
  if not is_moderator() then
    raise exception 'Not allowed';
  end if;

  if p_location_photo_id is not null then
    if not exists (
      select 1 from location_photos p
      where p.id = p_location_photo_id and moderator_may_see_location(p.location_id)
    ) then
      raise exception 'Not allowed';
    end if;
    update location_photos
       set removed_at = stamp, hidden_at = null
     where id = p_location_photo_id;
  end if;
  if p_review_photo_id is not null then
    if not exists (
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
