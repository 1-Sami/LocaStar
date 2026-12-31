-- "Vilsta vollyboll", Eskilstuna (owner, 2026-12-31): the same street as
-- Muninparken (0238), with Vilsta in the address where the town belongs.
-- Vilsta is the recreation area; the town is Eskilstuna, which the town field
-- already said. Only the address text changes; the pin stays. Old value saved
-- in location_city_corrections.

insert into public.location_city_corrections (location_id, old_city, new_city, old_address, new_address, reason)
select id, city, city, address, 'Vilstavägen 9, 632 29 Eskilstuna', 'owner 0239: Vilsta is the recreation area, the town is Eskilstuna'
from public.locations where id = '029e2274-7563-4fdd-906d-21aa515a087a' and address = 'Vilstavägen 9, 632 29 Vilsta';

update public.locations set address = 'Vilstavägen 9, 632 29 Eskilstuna'
where id = '029e2274-7563-4fdd-906d-21aa515a087a' and address = 'Vilstavägen 9, 632 29 Vilsta';
