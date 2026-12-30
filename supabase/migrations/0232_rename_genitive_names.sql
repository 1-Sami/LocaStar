-- Places named only with their municipality and an s ("Gotlands",
-- "Söderköpings"), and three named just "Borås" or "Sotenäs" (owner,
-- 2026-12-30): activity + place. A boat ramp in the map data is Båtramp; a
-- bathing or water place takes its lake's name when the map knows it; a horse
-- track tagged horse racing is Travbana, else Ridbana; otherwise the SCB
-- tätort, a village within 5 km or a hamlet within 2 km, else the
-- municipality. No two get the same name. Old names kept in
-- location_name_renames, batch 'genitive-2026-12-30'.
with v(id, old_name, new_name) as (values
  ('8ee8ba52-7976-46f9-9c1f-8e63e9bc61cf'::uuid, 'Arjeplogs', 'Vandringsled, Arjeplog'),
  ('ee62095f-bbda-4b94-be07-2e392c2b74c4'::uuid, 'Arjeplogs', 'Badplats, Storavan'),
  ('29cbdc0d-a02a-422f-9c6b-65615bfb74c7'::uuid, 'Arvidsjaurs', 'Båtramp, Långträsket'),
  ('4674ffc5-a4e5-4d6d-92cf-157375ff32c9'::uuid, 'Askersunds', 'Lekplats, Södra Kärra'),
  ('a0de022d-0a8a-4a4a-be4f-1669d1bf0300'::uuid, 'Borås', 'Fiskeplats, Stora Transåssjön'),
  ('5e7021f1-1885-4680-9172-c772909d1700'::uuid, 'Borås', 'Skjutbana, Storängen'),
  ('68f2dfb7-4dc9-4a07-bf71-a9073e0fd29d'::uuid, 'Dals-Eds', 'Travbana, Bondemon'),
  ('dc4f7df1-b25a-4014-b537-ce4a81522193'::uuid, 'Enköpings', 'Båtramp, Mälaren'),
  ('5b67dfd3-71b2-4ac6-9eb8-bc36108b7355'::uuid, 'Eslövs', 'Löparbana, Stockamöllan'),
  ('55b16767-5973-480a-8ece-81dde56135bb'::uuid, 'Falkenbergs', 'Vattenaktiviteter, Falkenberg'),
  ('65f96703-888b-47e1-96fb-294359384a8c'::uuid, 'Filipstads', 'Båtramp, Alstern'),
  ('41edc5e1-350c-42ac-9da2-a4916cd2b672'::uuid, 'Filipstads', 'Badplats, Djuprämmen'),
  ('1f2d9044-8fe0-4500-bd6f-b08f63a23ed0'::uuid, 'Filipstads', 'Isbana, Långban'),
  ('fe9bd2c7-56d7-4e27-b095-c22f56210bf8'::uuid, 'Flens', 'Lekplats, Stenstorp'),
  ('49c4e2cd-7f08-4397-b14d-1eef5c0452cf'::uuid, 'Gislaveds', 'Boulebana, Nissafors'),
  ('8df34d77-09f9-4310-8090-fcb3a8d842df'::uuid, 'Gislaveds', 'Lekplats, Ulvestorp'),
  ('2f0d5010-9458-452c-9dd3-6a35413ef472'::uuid, 'Gotlands', 'Fotbollsplan, Gothem'),
  ('0c04c959-2b4d-4674-a304-9652bc373767'::uuid, 'Gotlands', 'Motorbana, Gotland'),
  ('d45ea29a-aa9e-40f3-8032-10e7486ef7bb'::uuid, 'Gotlands', 'Badplats, Gotland'),
  ('6f503d8a-f2d3-46d9-b964-9be926e8953e'::uuid, 'Gotlands', 'Lekplats, Katthammarsvik'),
  ('c236911e-e3d2-44ee-a3d2-39f9eabb5a39'::uuid, 'Härjedalens', 'Camping, Härjedalen'),
  ('0941568d-45c8-47cf-8cac-6ed6dc6371fc'::uuid, 'Hässleholms', 'Båtramp, Lursjön'),
  ('3e030e16-9fca-41f3-8aa3-4bdfe07dac4b'::uuid, 'Jokkmokks', 'Båtramp, Juohkeljávrre'),
  ('285d0422-d843-4ec9-9b1a-2f47b8f84289'::uuid, 'Jokkmokks', 'Badplats, Bievrávrre'),
  ('9d0ffddb-1822-4225-b0fa-83e92030b0a6'::uuid, 'Jokkmokks', 'Badplats, Álggajávrre'),
  ('05d67670-a210-42bd-a767-903160e8d735'::uuid, 'Jönköpings', 'Badplats, Vättern'),
  ('1faeb098-3652-4c02-8347-575916aed5cc'::uuid, 'Karlstads', 'Badplats, Vänern'),
  ('57f0aa5a-42ba-433a-a33e-1e861b809db6'::uuid, 'Kristianstads', 'Cykelled, Österslöv'),
  ('e6037f03-1d35-4f41-93fa-d90e6b984204'::uuid, 'Krokoms', 'Motorbana, Krokom'),
  ('7ee0e26c-6395-4a1c-8d3d-4b4b5f4d1261'::uuid, 'Ljusdals', 'Badplats, Övre Lomsjön'),
  ('af2e2749-c41b-466a-b6bd-7eedcaddeb7d'::uuid, 'Ljusnarsbergs', 'Minigolf, Grängesberg'),
  ('cd84a651-a21f-40e3-89b8-f329c40ea593'::uuid, 'Malung-Sälens', 'Båtramp, Höljetjärnen'),
  ('7ebe7e7e-fe7a-4c46-ab0f-354bcca6832f'::uuid, 'Malung-Sälens', 'Minigolf, Gusjön'),
  ('5bbb1a1b-36f9-4589-9f9b-1e93be80209c'::uuid, 'Mariestads', 'Lekplats, Mariestad'),
  ('5ed16234-da0f-4df0-8891-f3366ba1b33d'::uuid, 'Norbergs', 'Fotbollsplan, Högfors'),
  ('b05d4786-f3ca-4194-ad87-bd8b0658546b'::uuid, 'Ovanåkers', 'Motorbana, Voxna'),
  ('2df8b12e-1e26-4a2b-9af0-1a4c7d44f1e1'::uuid, 'Skinnskattebergs', 'Fotbollsplan, Bäck'),
  ('3bd35df1-1b5e-4ecd-858e-b6dc3e99f5b2'::uuid, 'Sotenäs', 'Lekplats, Sotenäs'),
  ('3507dc5e-89f4-4ca3-87b2-23737a5d9de1'::uuid, 'Strömsunds', 'Badplats, Gåxsjön'),
  ('9f374b04-ae48-42cc-bc6f-5c932b2d7bf2'::uuid, 'Strömsunds', 'Badplats, Austre Sipmeken'),
  ('9a32cd3d-1633-47a6-bbfd-3f88b16fa6fb'::uuid, 'Söderhamns', 'Lekplats, Söderhamn'),
  ('8cfbee76-562e-4849-82aa-40d08f145abe'::uuid, 'Söderköpings', 'Båtramp, Tyrislöt'),
  ('a4331cb3-36bc-46fb-8773-c5f80dae33ba'::uuid, 'Söderköpings', 'Hundrastgård, Tyrislöt'),
  ('e44e985a-7ff2-42f4-b998-c1d77c60e398'::uuid, 'Söderköpings', 'Lekplats, Mon'),
  ('adfabaf2-c42b-4dc8-91d5-ca552c0b1715'::uuid, 'Tanums', 'Båtramp, Södra Kornsjön'),
  ('97a20998-bbc2-488f-bfce-782883dbe094'::uuid, 'Tanums', 'Vattenaktiviteter, Tanum'),
  ('f759c1f8-66c7-4b66-88ac-8a6c6ade9c5c'::uuid, 'Tierps', 'Motorbana, Skälsjötorpen'),
  ('50d83e22-3313-4ffe-824b-869322a89e0d'::uuid, 'Valdemarsviks', 'Badplats, Valdemarsvik'),
  ('2f632dc7-0a8d-4071-ade8-50aeeb09d32a'::uuid, 'Valdemarsviks', 'Vandringsled, Valdemarsvik'),
  ('98f0d8ee-a1b5-4ee4-952d-c99f244b15d6'::uuid, 'Varbergs', 'BMX-bana, Åkulla'),
  ('2bf7125c-dca3-4d82-b6bb-d9af937b7e3e'::uuid, 'Vindelns', 'Motorbana, Åmsele'),
  ('16de57dc-213b-4746-b266-c3bc585ef47e'::uuid, 'Årjängs', 'Båtramp, Gladåkern'),
  ('207e7cdd-7b8f-4c19-b9c5-84bc02521b6e'::uuid, 'Årjängs', 'Lekplats, Söpplanda'),
  ('d2d71f42-8ff1-4a6d-9c6a-926970c6132b'::uuid, 'Älvdalens', 'Vattenaktiviteter, Grövelsjön'),
  ('0e9135bc-2ab0-449a-ba73-dfcd6c08bd99'::uuid, 'Östhammars', 'Vattenaktiviteter, Östhammar'),
  ('c27a4c7f-9da6-4efe-81be-ec89a4915723'::uuid, 'Östhammars', 'Travbana, Alunda')
),
saved as (
  insert into location_name_renames (location_id, batch, old_name, new_name)
  select l.id, 'genitive-2026-12-30', v.old_name, v.new_name from v join locations l on l.id = v.id and l.name = v.old_name
  returning location_id, new_name
)
update locations l set name = s.new_name from saved s where l.id = s.location_id;
