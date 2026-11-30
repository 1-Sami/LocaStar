-- Remove 36 "Public art" places that no longer exist or cannot be identified.
--
-- The OpenStreetMap import took every tourism=artwork, and an artwork with no
-- name was titled after the street it stands on. On 2026-11-30 the owner found
-- three in a row that were hard to find or missing (two deleted by hand, the
-- third Lokes gränd, Gnesta) and asked for the same treatment as the pools in
-- 0165: nothing misleading, nothing on private property.
--
-- All 72 imported public-art places were re-matched to OSM by position. None
-- carries access=private, so that test alone finds nothing. Removed instead:
--   * 3 whose OSM object is gone from that spot (nearest artwork 68-1,700 m
--     away). One, Adamstorpsvägen, had been reported as incorrect on 11-26.
--   * 33 with no name, no artist, no date and no Wikidata in OSM — a street
--     name for a title and nothing to say what to look for. Some are real
--     public sculptures; some will be garden figures or long gone. The owner
--     chose to lose the real ones rather than keep the misleading ones.
-- Kept: 36 with a name or an artist (Fantasifågeln, Gestalt i storm, Björnen
-- in Sveg, Saab 37 Viggen...), plus the two added by users: 38 in all.
--
-- None of the 36 had a review, photo, save, list entry, share or claim. All
-- are in the owner's backup of 2026-11-27, which is how to bring one back.
-- The id is the target, never a filter.

with removed(id, place, reason) as (values
  ('1e750542-9641-42dd-8b90-5b6204cdea3f', 'Purkijaur, Jokkmokk', 'no artwork in OSM here any more (nearest 68 m away)'),
  ('0992b87b-2b30-425a-9f90-e5b652ff3b88', 'Adamstorpsvägen, Linköping', 'no artwork in OSM here any more (nearest object 1.7 km away); reported incorrect 2026-11-26'),
  ('3781524c-b047-4f0a-ad22-60cd5dfeea4d', 'Obbolabron, Umeå', 'no artwork in OSM here any more (nearest 118 m away)'),
  ('e693eedf-2427-43e9-8852-ac08528f4ecf', 'Rosvik, Piteå', 'node/12097734359 · unnamed installation, no artist, no date'),
  ('35594c13-40f1-476c-a383-b1e8c4c15eb1', 'Östra Storgatan, Jönköping', 'node/12902574967 · unnamed sculpture, no artist, no date'),
  ('396efd30-c666-4434-8c4e-d5eb06bd2948', 'Gränssjö, Storuman', 'node/12111476100 · unnamed statue, no artist, no date'),
  ('58505926-47bd-4a0a-a843-147dbb3f092b', 'Knektegårdsgatan, Alingsås', 'node/4338795084 · unnamed sculpture, no artist, no date'),
  ('59943837-3c38-4601-ac4a-f13fe95bc948', 'Bygatan, Åre', 'node/14019825935 · unnamed bust, no artist, no date'),
  ('65cca6b9-8b5c-446d-ab12-078a0826a9fb', 'Vintergatan, Gällivare', 'node/1379019522 · unnamed artwork, no artist, no date'),
  ('6c4781ba-3335-4ad4-bc7f-73c23a7ca34c', 'Skattagård, Halmstad', 'node/9865235268 · unnamed statue, no artist, no date'),
  ('43a7fba0-1546-428e-a1c9-b2a79e822b2d', 'Hamngatan, Marstrand', 'node/3792832443 · unnamed sculpture, no artist, no date'),
  ('25d018c9-95fd-4492-9561-e1d706be9339', 'Mossvägen, Sandviken', 'node/13154609866 · unnamed artwork, no artist, no date'),
  ('d06c1e63-de90-4f9d-a9ba-746289c38363', 'Hornvägen, Karlskrona', 'node/11913937782 · unnamed statue, no artist, no date'),
  ('e565753e-5f1b-4bbf-90e3-8fe8ccc19840', 'Åsele, Åsele', 'node/1827374015 · unnamed artwork, no artist, no date'),
  ('0d660bad-0c5e-48df-8ad2-9ea5ea5832a3', 'Storgatan, Mörbylånga', 'node/4792899648 · unnamed sculpture, no artist, no date'),
  ('29892359-3e73-4393-a33b-13fa52669649', 'Göteborgsvägen, Kungsbacka', 'node/12500980425 · unnamed artwork, no artist, no date'),
  ('44f6bc2d-35fb-42e0-a757-1badb6e497ea', 'Kaplansgatan, Orsa', 'node/8743025184 · unnamed sculpture, no artist, no date'),
  ('3d6326ab-76db-406e-ab73-eb5af3b1720a', 'Fannbyn, Östersund', 'node/7658739675 · unnamed artwork, no artist, no date'),
  ('1631ed86-3b66-4089-a5f7-a0c33065771e', 'Lokes gränd, Gnesta', 'node/5831696339 · unnamed sculpture, no artist, no date'),
  ('72d3838a-af5f-40bc-9b3a-93d8313bb10c', 'E 16, Vansbro', 'node/11080348005 · unnamed artwork, no artist, no date'),
  ('7b8547ce-99aa-4872-86ae-09e65265ec45', 'Lokstallet, Kiruna', 'node/7719615546 · unnamed installation, no artist, no date'),
  ('840d1ba9-3cf4-476e-936d-6ada5d5d01ae', 'Kvarsebo, Norrköping', 'node/8266155842 · unnamed artwork, no artist, no date'),
  ('87be9bb6-5512-4161-94ff-133e2bf37a6f', 'Balingsta, Uppsala', 'node/13852424389 · unnamed statue, no artist, no date'),
  ('8c90aad9-4cc6-4f79-935d-a368802de0f8', 'Kungsgatan, Sollefteå', 'node/6591866127 · unnamed artwork, no artist, no date'),
  ('92fae85e-a652-4ff0-9315-f0a5be169ee2', 'Älvsbacka, Skellefteå', 'node/2357674696 · unnamed artwork, no artist, no date'),
  ('9d82f50a-3a59-46d8-a42b-0c179f878652', 'Abmorvägen, Arvidsjaur', 'node/9009920402 · unnamed painting, no artist, no date'),
  ('a356acee-2dd9-49be-a2f2-36c4f4e68b2c', 'Stantorsgatan, Robertsfors', 'node/4747510760 · unnamed sculpture, no artist, no date'),
  ('a6cd1448-f7a7-4b0e-8050-69cba8ccc227', 'Solviksvägen, Vindeln', 'node/13058121615 · unnamed sculpture, no artist, no date'),
  ('a9a98ddc-7d78-4fff-bf36-c199214d2890', 'Sågbrovägen, Bengtsfors', 'node/13127849173 · unnamed sculpture, no artist, no date'),
  ('bb44bdc5-b871-4e19-8f08-ecc2b28f9176', 'Hamngatan, Kungshamn', 'node/12150011780 · unnamed sculpture, no artist, no date'),
  ('c2987047-83b5-404f-adc4-44f5b6fbbd07', 'Kyrkogatan, Torsby', 'node/5087309260 · unnamed mural, no artist, no date'),
  ('cdc67209-e45b-49ee-89b1-2a7a3dd834a3', 'Bangatan, Örkelljunga', 'node/6698016804 · unnamed statue, no artist, no date'),
  ('dd05521e-4d6f-46cf-b6ab-75d5ae9271a5', 'Västergatan, Växjö', 'node/13081288050 · unnamed statue, no artist, no date'),
  ('e6c885ce-2c6f-4300-8314-fb36b1bba192', 'Clevevägen, Skoghall', 'node/7619733060 · unnamed statue, no artist, no date'),
  ('f7c0746b-3709-4f66-b1d9-7f87299a6b12', 'Björkhyttevägen, Lindesberg', 'node/13092836251 · unnamed sculpture, no artist, no date'),
  ('fdc9ecba-d059-4526-b3e7-f416175a30f4', 'Palmviksrondellen, Arvika', 'node/7986430209 · unnamed installation, no artist, no date')
)
delete from locations l
using removed r
where l.id = r.id::uuid
  and l.created_by is null
  and l.review_count = 0;
