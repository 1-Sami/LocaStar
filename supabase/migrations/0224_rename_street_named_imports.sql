-- Imported places called only by their street ("Sågvägen") get the activity
-- in front: "Basketplan, Sågvägen" (owner, 2026-12-30). Only:
--   * imports nobody has touched: no creator, no organisation, and no name
--     change in moderation_actions — never a name a person wrote or changed;
--   * whose name is still exactly the street of their own address;
--   * with one activity, and one of the 17 whose word the owner accepted.
-- Skiing, horse tracks, track and field, water activities and the rest wait.
-- Every old name is kept in location_name_renames (batch 'street-2026-12-30').
-- "Blå vägen" is the E12, 400 km long: the nearest village within 5 km is
-- used instead, else "Blå vägen" itself (owner's choice for now).
-- Applied 2026-12-30: 3,988 places.
with w(slug, word) as (values
  ('playgrounds','Lekplats'),('basketball','Basketplan'),('football','Fotbollsplan'),('dog-parks','Hundrastgård'),
  ('skatepark','Skatepark'),('gyms-outside','Utegym'),('ice-skating','Isbana'),('boule','Boulebana'),
  ('outdoor','Friluftsområde'),('mini-golf','Minigolf'),('shooting-range','Skjutbana'),('beaches','Badplats'),
  ('riding-school','Ridskola'),('race-tracks-vehicle','Motorbana'),('grill-sites','Grillplats'),('tennis','Tennisbana'),
  ('picknick-parks','Picknickplats')),
-- Blå vägen: village within 5 km of each place (OpenStreetMap, 2026-12-30).
bla(lat, lng, village) as (values (64.2471, 19.3181, 'Granö'), (64.2294, 19.3545, 'Granö'), (64.8300, 18.0340, 'Blåviksjön'), (65.0468, 17.4448, 'Barsele')),
l as (
  select l.id, l.name, l.lat, l.lng, trim(split_part(coalesce(l.address, ''), ',', 1)) street,
    (select array_agg(c.slug) from location_categories lc join categories c on c.id = lc.category_id where lc.location_id = l.id) slugs
  from locations l
  where l.status = 'active' and l.visibility = 'public' and l.created_by is null and l.organisation_id is null
    and not exists (select 1 from moderation_actions m where m.action = 'location_edited' and m.target_id = l.id and m.detail -> 'changes' ? 'name')
),
c as (
  select l.id, l.name,
    w.word || ', ' || coalesce(
      (select b.village from bla b where lower(l.name) = 'blå vägen' and round(l.lat::numeric, 4) = b.lat and round(l.lng::numeric, 4) = b.lng),
      l.name) new_name
  from l join w on w.slug = l.slugs[1]
  where array_length(l.slugs, 1) = 1
    and lower(l.name) = lower(regexp_replace(l.street, '\s+\d+[A-Za-z]?$', ''))
),
saved as (
  insert into location_name_renames (location_id, batch, old_name, new_name)
  select id, 'street-2026-12-30', name, new_name from c
  returning location_id, new_name
)
update locations l set name = s.new_name from saved s where l.id = s.location_id;
