-- Owner, 2026-12-30: the running track on Lundavägen in Burlöv is in Arlöv,
-- not "Burlövs egnahem" (0231). Old town kept in location_city_corrections.
with saved as (
  insert into location_city_corrections (location_id, old_city, new_city, reason, corrected_at)
  select id, city, 'Arlöv', 'owner-2026-12-30', now() from locations
  where id = 'ca6604cd-e258-4735-a112-2a13a9e9eb62' and city = 'Burlövs egnahem'
  returning location_id
)
update locations l set city = 'Arlöv' from saved s where l.id = s.location_id;
