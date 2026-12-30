-- Places from the OpenStreetMap import that are the same place more than once
-- (owner, 2026-12-30). Only these groups, decided by the owner: same name, town
-- and activity, and every copy within 100 m of the others; Track & Field
-- Stadium within 200 m; and Väsjöbacken. The oldest copy of each group is kept.
-- Checked first: none of the others was in a list, saved, liked, reviewed,
-- shared or had a photo. They go to the trash (status removed, restorable for
-- 30 days, then purged), never deleted here, and each old address leads to
-- the copy that is kept (location_redirects, 0221). 36 groups, 45 places.
with l as (
  select l.id, l.name, coalesce(l.city, '') city, l.geom, l.created_at,
    (select c.name from location_categories lc join categories c on c.id = lc.category_id
     where lc.location_id = l.id order by c.name limit 1) cat
  from locations l
  where l.status = 'active' and l.visibility = 'public'
),
g as (
  select lower(trim(name)) n, lower(city) c, cat, array_agg(id order by created_at, id) ids
  from l group by 1, 2, 3 having count(*) > 1
),
d as (
  select g.*, (select max(st_distance(a.geom::geography, b.geom::geography))
               from l a, l b where a.id = any(g.ids) and b.id = any(g.ids)) maxd
  from g
),
q as (
  select * from d
  where maxd <= 100 or (cat = 'Track & Field Stadium' and maxd <= 200) or n = 'väsjöbacken'
),
pairs as (select unnest(ids[2:]) from_id, ids[1] to_id from q),
used as (
  select p.from_id from pairs p
  where exists (select 1 from list_items x where x.location_id = p.from_id)
     or exists (select 1 from saves x where x.location_id = p.from_id)
     or exists (select 1 from reviews x where x.location_id = p.from_id)
     or exists (select 1 from location_photos x where x.location_id = p.from_id)
     or exists (select 1 from location_shares x where x.location_id = p.from_id)
),
redirects as (
  insert into location_redirects (from_id, to_id, reason)
  select from_id, to_id, 'duplicate' from pairs where from_id not in (select from_id from used)
  returning from_id
)
update locations set status = 'removed', removal_reason = 'other'
where id in (select from_id from redirects);
