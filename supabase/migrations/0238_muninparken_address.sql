-- Muninparken, Eskilstuna (owner, 2026-12-31).
--
-- The pin is right and stays: it is on the parking lot about 200 m from the
-- playground, on purpose, so Directions lead to where people park. The
-- address was wrong: "Vasavägen 80, 633 56 Vilsta" is found 1.7 km from the
-- pin, which is also why 'Finns den redan?' missed it (0237). Vilsta is the
-- recreation area, not the town. The owner gave the street by the parking lot.
--
-- The town was already Eskilstuna, and no place has the town Vilsta, so only
-- the address changes. The pin does not move, so the town rule (0234) keeps
-- the town. Old value saved in location_city_corrections.

insert into public.location_city_corrections (location_id, old_city, new_city, old_address, new_address, reason)
select id, city, city, address, 'Vilstavägen 9, 632 29 Eskilstuna', 'owner 0238: Muninparken address, pin kept on the parking lot'
from public.locations where id = 'd9768bb9-e6c5-4f4a-8641-6f0341feb5e8' and address = 'Vasavägen 80, 633 56 Vilsta';

update public.locations set address = 'Vilstavägen 9, 632 29 Eskilstuna'
where id = 'd9768bb9-e6c5-4f4a-8641-6f0341feb5e8' and address = 'Vasavägen 80, 633 56 Vilsta';
