-- The second round of street-only names (owner, 2026-12-30): the activities
-- whose word had to come from the map data, read from OpenStreetMap at each
-- place's position on 2026-12-30.
--   Water activities: a slipway is Båtramp, one tagged for canoes or kayaks
--     Kanotplats, a marina Småbåtshamn, nothing found Vattenaktiviteter.
--   Horse track: Travbana only when the data says trotting (trav or sulky in
--     a name or description, the street name included), otherwise Ridbana.
--   Track and field: Friidrottsplats when jumps, throws or an athletics pitch
--     are mapped within 200 m of the track, otherwise Löparbana.
--   Skiing: only downhill pistes or lifts within 2.5 km Skidbacke, only
--     cross-country Skidspår, both or neither Skidområde.
-- "Blå vägen" gets the nearest village within 5 km, as in 0224.
--
-- Places are named by the first 8 characters of their id, to keep this file
-- small; a name only changes when exactly one place fits the prefix and the
-- rules of 0224 (an untouched import, one activity of these four, the name
-- still exactly the street). Old names kept in location_name_renames, batch
-- 'street-2026-12-30b'. Applied 2026-12-30.
with w(word, prefixes) as (values
  ('Båtramp', '{20284f2c,2eb0952e,2f292c08,2fe435ae,46747b19,47df8cd3,4f19ba43,4f6df094,56779ea4,56b7f627,6503818e,6ba7248c,82f67002,b93ee7e1,be7e66ed,e3a673ac,efaca9b9,09c5f54a,0b6f704a,0bae1600,0d0ef7f9,0f3e93f5,131f7903,220e9125,238955e7,23f9e6f8,3478f649,353a757e,40d46d6e,50ebb12d,53709579,57e764f9,5fcb1bbe,61cd4060,69cb9cda,7052606f,765c777a,7700bee3,77bc376b,7c84d1bf,7cb218ef,7f4404d7,7fc33518,81f244fa,8a60d25f,8c1168d3,8ca27744,8cfe52d4,91e8aaf9,93668ca1,941f606b,973f2fa5,98dfbe48,99032f91,9a674f83,9a7abfee,9e622b17,a3c9b3c0,a536e83c,a587268b,a8a1d847,ab149cbf,ae283358,ae8f1c86,af6681a3,af95b47c,b07766a8,b07dc525,b699f3ab,b7310d62,bb4adad3,bbca1de9,c157a9ae,c36765d8,c585fb55,c61520e5,c9120f36,c9278632,cc385899,cf1caac3,d15ec98c,d1f678dd,d3836768,d54a84f7,d82f9769,dc5b9e54,df705c7a,e0e6ed82,e2377636,e7b36484,e8c939e1,ea069596,eeebd335,f04cba70,f0f9f7b1,f1b4907b,f2ee8bb6,f36ebfd1,f531ed57,f8d90dff,f96bae18,fb8b4430,fc7dedc0,06a183f3,2a09a9a1,5fcf4bb5,75ffbe8e,888135e4,92f75236,9ca4f731,aa959249,bc3d9064,db379ee1,5136b887,5c78b581,5d929a2b,81d7c305,9a9d5e1c,2791c369,38cc192e,4adf1514,568980fa,18ce600b,1c5e922d,284e58d5,29b549e0,365db44d,57eb362c,61188063,2a121512,2d7bc70e,315ae7f0,35a1fb4f,4e4e7628,606c9987,1d56bae4,4acb155b,640d4f39,66605e82,20886753,53edaae7,5d3e4649,5e92ec84,5efc4cac,74160adc,778bc3d6,8ddeed74,0fada233,2717d399,2d7b4edf,30ad0114,40b4c578,4dacf39f,01c093c8,10041eb2,1d247bc9,24d809b3,6e7ec88c,13bdcaee,097c2438,1a357df4,4966c142}'::text[]),
  ('Kanotplats', '{4190b8aa,8514f0fc}'::text[]),
  ('Vattenaktiviteter', '{bf45817d,cfbebe7a,e8e624e9,f25ce2a0,7f229cdf,5978dd63,0c9fd9ec}'::text[]),
  ('Ridbana', '{65ad4834,aa32bc5e,965da9f1,6a12a8ed,e19e6cc3,ff1bc680,246f9d22,2c8b86c1,18f7ba8f,5e56f9c6,378cb517,a510087c,8a92a918,43dfa3fb,20b0dfae,af6fbc6b,d0aa5521,07363790,43f7bf8c,d247f295,44f45df5,095d74ad,47e946f9,68d3a85b,9b9bb45c,3534d847,e6eb4056,100b3bb0,5968edd3,1f52047d,32f10ac0,f79bcb4b,21cb759e,7c232146,f89af0bd,39fbfc8f,9d1e896d}'::text[]),
  ('Travbana', '{0051d202,0bcad341,3ec5726b,ba623a6b,d4e7bdbb,c5603145,9fb367c3}'::text[]),
  ('Friidrottsplats', '{2b1ec8ef,0010eb6d,b5234d92,3d4cbb5e,70062de4,c8b66453,a6b32813,e2441f2e,3d10047b,ab4353e1,54451132,cf248bc4,d683a38b,69430030,363a2152,aa935457,fca3d9b9,f5e48214,1386be7d,49eb1ecd,a125c9ed,4cd8e239,fca67940,7fae63c5,8be96144,c143c02f,50c1a27b,49072275,56248799,3ca4b57e,279761fe,f49dd2de,420d2bfa,d061daa1,9b2c7780,422febb3,99e41ab9,ea428c71,8662ee6c,589112b8,e09833f2,e4a99469,2895f553,8b79c682,4b0addfd,6ec728ae,a53bad44,990595c1,0a8744eb,9568caeb,d1c7d809,6e195170,0244bf8f,0f58b559,0929b5db,ee36cb27,1bcaa4ea,daad7fd0,12816c34,05217204,477980a6,e498d0e3,3ceca8b9,50cd58e0,0546e7cf,b3b8b010,dfc15761,36f27174,07523272,e772c54f,0ee32e0f,8d70906f,e0d4470c,354abdd3,27aa54bc,114e3150,7d493e87,06829016,34a0ea4f,5983bbf4,1e30c244,371bad54,db2a25e5,b2be1047,bc4a5324,f7fdd2f1,bc11b0e2,94d7fab7,307cb5be,2253bc23}'::text[]),
  ('Löparbana', '{66200b1a,f06f8d2d,60339278,697a2518,cfc2a70d,80c79455,83286319,5094d6f0,f2cc1dd7,873b8370,f5404a97,f309def0,4850a49d,3dbb9ee5,2f5fbdf2,490f17ec,d0304d2b,45333585,3c6d3841,d2d43037,63d55e2b,35f5e0e7,4544056b,fad05aa8,cf399168,e57d7d79,6620d487,4c6574a0,ff971eca,a75732ce,57d20dd7,99754d15,231265b6,1ad06118,06dd3756,c8f4d172,cd133410,0327c3a8,cf0a374e,738657ec,5d62a879,021a1d50,aeb526f9,fba07f14,7e862b73,063be019,dfe3f5cf,5c6f42e0,e84b9a0f,bf85af06,d0e16759,3809ae14,9ab9bf05,4b96f42d,7c0fdcc2,b7719743,c39692d5,28443791,7ba8672b,d9b67fc2,1af8a689,8d375c78,ce9bbf77,66256d91,4ac2f9ff,5aeed9a9,59d0ac5f,deed7a86,18026857,5b7f0f33,ab7f38ad,8fbe533d,7734804b,4be38e83,79baff48,60df8b1a,20372028,c04e156a,e1e467dd,b93e7db1,35939f6b,74073dc8,c29e9e34,c352b62f,6a4a9af3,9fde8a8e,fefb0985,fd42b2d5,e75e62b0,d5c5d2af,0b9fb0d1,fdd61fc9,53562918,c470c64b,dcca5c33,e6f5a1f9,60c70e48,c85012aa,ce4b8cbd,763216a3,b06c916f,fc51bdbd,0c2c3355,2b79572a,9448b98c,9c570b03,0f652696,0145ed24,e840181a,3900c724,6c4b8101,dc2fa098,6ef45975,b83033cf,d82aeb96,00e38dbf,65173670,50fd15dc,4974068c,47b8af7f,b955f927,b9e6829e,23813e4b,81d0abcf,e85bca72,8204b470,ca6604cd,77a4570e,f53d99ba,bec2c309,05114284,c75ed641,6d04c596,d19e2b1e,ba147b75,eace3adb,e6a3c272,157ba748,252d9fe9,2befc1ba,2df485af,9b0e0b23,b9d4af94,f376fce2,1ea07c2b,c540a540,caba4d01,82c6d253,e2c80787,ac2b942d,b6bbcc8e,053eda20,dd1e8ab0,8a57802a,33ee1e55,06503d9e,cc52739a,d3cfa089,8680f0f3,b69a170d,1e9a0e4e,6805fcca,749b4e4e,6e47d32f,a3735493,1a70172b,a5c94887,80acd6fa,0db0cad4,df4b1a79,30f90991,75432aac,551565dc,3fefb2bf,023ac9e1,1b0b8467,e7b36ddf,c2d35d4b,d17ca21d,c0f025eb,4057bf86,f9f1a150,b95e0770,8324ea2f,694d01f2,149248d3,da8ba45f,6c10f7c8,29d77f7d,7510bb50,164afc16,5b0daa62,b74f4b57,1a0cab87,a1fe1680,d0992f90,0b969fa6,a75ee812,7b57097c,ca65c9b0,10c28fea,f6765b37}'::text[]),
  ('Skidbacke', '{4bcc4e9b,4b5b3dd1}'::text[]),
  ('Skidområde', '{a51b1002,bf013e56,d8ca6262,0ad3a2c7,1ee7f041,e66e99d5}'::text[])
),
vil(prefix, village) as (values ('4f19ba43', 'Tärnaby'), ('4bcc4e9b', 'Slussfors'), ('d8ca6262', 'Stensele')),
cand as (
  select l.id, l.name, w.word, p.prefix
  from w cross join lateral unnest(w.prefixes) as p(prefix)
  join locations l on left(l.id::text, 8) = p.prefix
  where l.status = 'active' and l.visibility = 'public' and l.created_by is null and l.organisation_id is null
    and lower(l.name) = lower(regexp_replace(trim(split_part(coalesce(l.address, ''), ',', 1)), '\s+\d+[A-Za-z]?$', ''))
    and (select array_agg(c.slug) from location_categories lc join categories c on c.id = lc.category_id where lc.location_id = l.id)
        <@ array['water-activities', 'horse-track', 'track-and-field-stadium', 'skiing']
    and not exists (select 1 from moderation_actions m where m.action = 'location_edited' and m.target_id = l.id and m.detail -> 'changes' ? 'name')
),
one as (
  select c.id, c.name, c.word || ', ' || coalesce((select v.village from vil v where v.prefix = c.prefix), c.name) new_name
  from cand c
  where (select count(*) from cand c2 where c2.prefix = c.prefix) = 1
),
saved as (
  insert into location_name_renames (location_id, batch, old_name, new_name)
  select id, 'street-2026-12-30b', name, new_name from one
  returning location_id, new_name
)
update locations l set name = s.new_name from saved s where l.id = s.location_id;
