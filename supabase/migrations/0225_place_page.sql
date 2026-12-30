-- Everything a place page shows, in one request (owner, 2026-12-30: "one
-- request per place page: yes").
--
-- The website asked for a place in five to seven requests: the place, its
-- photos, the review photos, the reviews, the like counts, the reviewers'
-- levels and the places nearby. Each answer carries its own headers, and the
-- reviews were read twice (once for the gallery, once for the list). On the
-- free plan's egress quota, crawled place pages are most of the traffic.
--
-- SECURITY INVOKER on purpose: every select below runs under the caller's RLS,
-- exactly as the separate PostgREST requests did, so an anonymous visitor
-- gets null for a place they may not see and the page answers 404 as before.
-- The two helpers it calls (review_like_counts, achievement_counts_v2_for)
-- are the same SECURITY DEFINER functions the page already called directly.
--
-- The JSON keeps PostgREST's shapes (profiles, creator, owner, organisation,
-- location_categories[].categories, review_photos) so the TypeScript mappers
-- are shared with the separate fetches and cannot drift from them.
create or replace function public.place_page(p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with l as (
    -- The columns fetchLocationById selects, no more: a row-wide select would
    -- send columns the page never reads.
    select l.id, l.kind, l.name, l.description, l.address, l.city, l.country,
           l.phone, l.email, l.website, l.hours, l.hours_not_applicable,
           l.temporarily_closed, l.closed_until, l.avg_rating, l.review_count,
           l.created_by, l.creator_visible, l.visibility, l.status, l.starts_at,
           l.publish_at, l.created_at, l.expires_at, l.is_boosted, l.is_verified,
           l.claimed_by, l.available_summer, l.available_winter, l.is_free,
           l.other_category_detail, l.cancelled_at, l.cancel_reason, l.lat,
           l.lng, l.organisation_id, l.kommun_code
      from locations l where l.id = p_id
  ),
  r as (
    select rv.id, rv.user_id, rv.rating, rv.title, rv.body, rv.created_at,
      (select jsonb_build_object('username', pr.username, 'display_name', pr.display_name, 'avatar_url', pr.avatar_url,
                                 'role', pr.role, 'featured_badges', pr.featured_badges)
         from profiles pr where pr.id = rv.user_id) profiles,
      coalesce((select jsonb_agg(jsonb_build_object('id', rp.id, 'storage_path', rp.storage_path,
                                                    'hidden_at', rp.hidden_at, 'removed_at', rp.removed_at))
                  from review_photos rp where rp.review_id = rv.id), '[]'::jsonb) review_photos
    from reviews rv
    where rv.location_id = p_id and rv.status = 'visible' and exists (select 1 from l)
  )
  select case when not exists (select 1 from l) then jsonb_build_object('location', null) else jsonb_build_object(
    'location', (
      select to_jsonb(l)
        || jsonb_build_object(
          'creator', (select jsonb_build_object('username', pr.username, 'role', pr.role) from profiles pr where pr.id = l.created_by),
          'owner', (select jsonb_build_object('username', pr.username) from profiles pr where pr.id = l.claimed_by),
          'organisation', (select jsonb_build_object('slug', o.slug, 'name', o.name) from organisations o where o.id = l.organisation_id),
          'location_categories', coalesce((select jsonb_agg(jsonb_build_object('categories', jsonb_build_object('slug', c.slug, 'name', c.name)))
                                             from location_categories lc join categories c on c.id = lc.category_id
                                            where lc.location_id = l.id), '[]'::jsonb))
      from l),
    'location_photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', lp.id, 'storage_path', lp.storage_path, 'sort_order', lp.sort_order,
                                          'user_id', lp.user_id, 'removed_at', lp.removed_at,
                                          'profiles', (select jsonb_build_object('username', pr.username) from profiles pr where pr.id = lp.user_id),
                                          'locations', (select jsonb_build_object('creator_visible', l.creator_visible, 'created_by', l.created_by) from l))
                       order by lp.sort_order, lp.created_at)
        from location_photos lp where lp.location_id = p_id and lp.hidden_at is null), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from r), '[]'::jsonb),
    'like_counts', coalesce((select jsonb_agg(to_jsonb(k)) from review_like_counts((select array_agg(id) from r)) k), '[]'::jsonb),
    'levels', coalesce((select jsonb_agg(to_jsonb(a))
                          from achievement_counts_v2_for((select array_agg(distinct user_id) from r where user_id is not null)) a), '[]'::jsonb),
    -- Four within 10 km plus this place itself, which the page drops. None
    -- for a private event, which never showed any.
    'nearby', coalesce((select jsonb_agg(to_jsonb(n))
                          from l, nearby_locations_brief(l.lat, l.lng, 10000, null, null, 5, null) n
                         where l.visibility <> 'private'), '[]'::jsonb)
  ) end
$$;

revoke all on function public.place_page(uuid) from public;
grant execute on function public.place_page(uuid) to anon, authenticated, service_role;
