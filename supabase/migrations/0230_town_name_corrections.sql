-- Two towns corrected by the owner after 0229 (2026-12-30): Grödingevallen
-- is in Grödinge, and the basketball court on Alfred Nobels Allé is in
-- Flemingsberg, not Tullinge. Old towns kept in location_city_corrections.
with fix(id, town) as (values
  ('54b11cf7-173e-454f-b734-7b64c495dd28'::uuid, 'Grödinge'),
  ('292e0c87-9851-44f0-b561-68894147b75e'::uuid, 'Flemingsberg')
),
saved as (
  insert into location_city_corrections (location_id, old_city, new_city, reason, corrected_at)
  select l.id, l.city, f.town, 'owner-2026-12-30', now() from fix f join locations l on l.id = f.id
  returning location_id, new_city
)
update locations l set city = s.new_city from saved s where l.id = s.location_id;
