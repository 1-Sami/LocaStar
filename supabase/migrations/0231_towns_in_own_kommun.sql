-- Towns that belonged to another municipality (owner, 2026-12-30), set by
-- position: the municipality checked against OpenStreetMap's official borders
-- (it agreed for all 44), then the SCB town rules of 0229 inside it, else the
-- municipality's own name, never a town of another municipality. Parish
-- names (Ljung, Tuna, Högsjö) give way to the SCB town; Nora is kept.
-- Old towns kept in location_city_corrections, reason 'own-kommun-2026-12-30'.
with fix(id, town, old_town) as (values
  ('0b21eb51-2cbf-49b5-b9d7-1a7b1f869651'::uuid, 'Eksjö', 'Nässjö'),
  ('0b5cec65-d652-465b-af11-cba00d33a812'::uuid, 'Lund', 'Sjöbo'),
  ('0c0398bb-3458-42b8-89a4-96f4f99d30d7'::uuid, 'Matfors', 'Tuna'),
  ('0cefee59-bd95-424f-b894-2467a9861669'::uuid, 'Ljungskile', 'Ljung'),
  ('1d0c810b-52c9-4b71-8cbd-b336e2375548'::uuid, 'Bunn', 'Jönköping'),
  ('20fa980d-c3fa-4223-9471-33c74ea7e976'::uuid, 'Matfors', 'Tuna'),
  ('2c42a77a-df3c-4c9e-b53a-a0cad26c58f9'::uuid, 'Sundbyberg', 'Stockholm'),
  ('2ca6d082-b1c4-44a5-9298-7d413f26e905'::uuid, 'Orsa', 'Mora'),
  ('436b3481-f51c-4244-bcd4-21d9e99d1076'::uuid, 'Arlöv', 'Malmö'),
  ('4970fdf5-e418-4367-87b9-481880439f49'::uuid, 'Jonsboda', 'Ljungby'),
  ('4a77cc1c-bc7e-4568-a13a-a92f8d41762b'::uuid, 'Malmen', 'Nybro'),
  ('5978dd63-737d-4c6c-8355-85222415d601'::uuid, 'Älmhult', 'Osby'),
  ('5cf56028-8643-4022-9943-4d8cfdd2eede'::uuid, 'Arlöv', 'Malmö'),
  ('5eac20ad-9afd-4e39-9a21-273e5086764a'::uuid, 'Göteborg', 'Öckerö'),
  ('668bd000-739c-401b-a560-e3634542bed4'::uuid, 'Norrköping', 'Söderköping'),
  ('68f68925-c802-4f6c-b333-867512d6d345'::uuid, 'Karlsborg', 'Laxå'),
  ('6d25e55a-be6f-45ff-9c81-0b1451052dec'::uuid, 'Ronneby', 'Nättraby'),
  ('6dd77b76-8474-47e2-95c1-f07e648c8955'::uuid, 'Utansjö', 'Högsjö'),
  ('6ed2096a-b030-4eed-b97a-6f95f0057429'::uuid, 'Utansjö', 'Högsjö'),
  ('7322b5b8-2354-4d53-9938-93832a8ea02c'::uuid, 'Vattjom', 'Tuna'),
  ('738d94a1-8d05-4dad-8b17-3005129ad8e4'::uuid, 'Arlöv', 'Malmö'),
  ('73f2e9ef-f0b2-4469-899b-a31d00a2b2d8'::uuid, 'Karlsborg', 'Laxå'),
  ('78183835-c72b-477c-a9db-4614d4fee0ed'::uuid, 'Torsås', 'Kalmar'),
  ('7c84d1bf-1dc8-4c9d-a49b-d9a0eaa17041'::uuid, 'Kårsta', 'Norrtälje'),
  ('827a190a-59a3-4abe-ab5f-e89fe32e1a7d'::uuid, 'Habo', 'Jönköping'),
  ('8b9abfa8-15db-4e87-a1d1-3ef48305afbf'::uuid, 'Lövsta', 'Stockholm'),
  ('8f25347b-f874-47d2-b394-427c5d9785e6'::uuid, 'Ljungskile', 'Ljung'),
  ('94b52174-1a34-4e38-8949-fd8b908f556b'::uuid, 'Tumba', 'Södertälje'),
  ('95ee7658-dbff-44f6-9fa5-e31e072ed2c7'::uuid, 'Matfors', 'Tuna'),
  ('9b01d523-0808-4d72-8d17-393d318e4384'::uuid, 'Ljungskile', 'Ljung'),
  ('9becda67-9cfa-4a08-831a-ae31e172892f'::uuid, 'Göteborg', 'Öckerö'),
  ('9d02544e-e684-46d4-af09-913b4ec5971b'::uuid, 'Matfors', 'Tuna'),
  ('b280b77d-bc74-42e5-bff7-887647c5db63'::uuid, 'Grinneröd', 'Ljung'),
  ('c2e82aa4-5e2a-4751-92ba-c03db9932eb6'::uuid, 'Arlöv', 'Malmö'),
  ('ca6604cd-e258-4735-a112-2a13a9e9eb62'::uuid, 'Burlövs egnahem', 'Malmö'),
  ('cd0ebec5-e4bc-4eef-8ca8-93f4f1f2d1c1'::uuid, 'Vetlanda', 'Uppvidinge'),
  ('d171ab5d-c8a9-44be-b641-59a6837eb5da'::uuid, 'Årred', 'Ulricehamn'),
  ('d7318ebb-9841-4300-97b0-9cf97fc4e1e4'::uuid, 'Säter', 'Borlänge'),
  ('e0621d95-5dec-4fcf-872a-db93b665ae01'::uuid, 'Tyttbo', 'Avesta'),
  ('e6d66cf3-97c0-4909-8dcd-f3ea23f897ba'::uuid, 'Gullspång', 'Laxå'),
  ('f1ab3709-be8b-499e-a024-f7d0f4385948'::uuid, 'Ljungskile', 'Ljung'),
  ('f24169ae-e22d-4e1f-8005-401c8d994958'::uuid, 'Jonsered', 'Lerum'),
  ('ff6943ae-c57a-45c0-8440-107576325c8e'::uuid, 'Ås', 'Östersund')
),
saved as (
  insert into location_city_corrections (location_id, old_city, new_city, reason, corrected_at)
  select l.id, l.city, f.town, 'own-kommun-2026-12-30', now() from fix f join locations l on l.id = f.id and l.city = f.old_town
  returning location_id, new_city
)
update locations l set city = s.new_city from saved s where l.id = s.location_id;
