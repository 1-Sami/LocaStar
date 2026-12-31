-- Towns added to addresses that ended at the postcode (owner, 2026-12-31).
--
-- Six places people added had addresses like "Borgvägen 10, 145 68": no
-- town, so an address search found the same street and number in another
-- town (Sollentuna instead of Hallunda). The town is the one the town rule
-- (0234) gives for the place, which is the place's own town field; for the
-- one place with no town field (Stockholmsjul 2026) it is Stockholm, and the
-- field is filled in too.
--
-- The two places on "Albyvägen 20, 145 59" are left as they are on purpose
-- (owner): their pins are 550-650 m from the street, and Sami checks those.
-- Old values in location_city_corrections.

with targets as (
  select l.id, l.city as old_city, l.address as old_address,
         public.town_for_place(l.geom, l.kommun_code, l.city, l.name, l.address) as town
    from public.locations l
   where l.id in ('da7b55eb-91dc-495c-aa36-e0ddacc44ae1','ed0f16e1-5675-4427-849e-e28347bd22ad',
                  '9542e707-6e6d-48a0-8ae1-85460e8ca1db','1f149ef8-acff-4570-a140-7c974ba16f3c',
                  'af0e270d-b94d-4c5b-8882-1283a7604fb1','7c1660cc-954c-4bc8-af74-fe215ccd0971')
     and l.address ~ '\d{3} ?\d{2}\s*$'
), saved as (
  insert into public.location_city_corrections (location_id, old_city, new_city, old_address, new_address, reason)
  select id, old_city, coalesce(old_city, town), old_address, rtrim(old_address) || ' ' || town,
         'owner 0240: town added to an address that ended at the postcode'
    from targets where town is not null
  returning location_id, new_city, new_address
)
update public.locations l
   set address = s.new_address, city = s.new_city
  from saved s
 where l.id = s.location_id;
