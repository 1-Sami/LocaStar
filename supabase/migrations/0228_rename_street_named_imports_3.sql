-- Street-only names, round three (owner, 2026-12-30).
--
-- 1. Horse tracks: the owner's earlier rule was wrong. Every track tagged as
--    horse racing in OpenStreetMap is Travbana; Ridbana stays only for the
--    riding tracks. 30 places named "Ridbana, …" by 0227 become "Travbana, …".
-- 2. The remaining activities get their word: fixed words, plus from the map
--    data Beachvolleyplan / Volleybollplan; Badplats for a swimming area,
--    Simhall for an indoor pool, otherwise Utomhusbad; Fågeltorn for a tower,
--    Fågelgömsle only when tagged as a hide, otherwise Fågelskådning.
--    "Blå vägen" gets the nearest village within 5 km (Kattisavan).
--
-- Places are named by the first 8 characters of their id (see 0227), and
-- change only when exactly one place fits the prefix and the rules. Old names
-- kept in location_name_renames, batch 'street-2026-12-30c'.

with t(prefix, old_name) as (values
  ('65ad4834', 'Ridbana, Kvarnfallsvägen'),
  ('965da9f1', 'Ridbana, Bobergs kustväg'),
  ('6a12a8ed', 'Ridbana, Hagmyren'),
  ('e19e6cc3', 'Ridbana, Rundelsgatan'),
  ('246f9d22', 'Ridbana, Fyråvägen'),
  ('2c8b86c1', 'Ridbana, Gislövs Strandväg'),
  ('18f7ba8f', 'Ridbana, Annelundsvägen'),
  ('5e56f9c6', 'Ridbana, Ammerbäcksvägen'),
  ('a510087c', 'Ridbana, Killans stig'),
  ('8a92a918', 'Ridbana, Sundbybergskopplet'),
  ('43dfa3fb', 'Ridbana, Galoppvägen'),
  ('d0aa5521', 'Ridbana, Öjabyvägen'),
  ('43f7bf8c', 'Ridbana, Furuhillsvägen'),
  ('d247f295', 'Ridbana, Edsbyvägen'),
  ('44f45df5', 'Ridbana, Charles väg'),
  ('47e946f9', 'Ridbana, Ålafiskevägen'),
  ('68d3a85b', 'Ridbana, Hagmarksvägen'),
  ('9b9bb45c', 'Ridbana, Slottsvägen'),
  ('3534d847', 'Ridbana, Södra Glasmästargatan'),
  ('e6eb4056', 'Ridbana, Tallvägen'),
  ('100b3bb0', 'Ridbana, Södra Hörksvägen'),
  ('5968edd3', 'Ridbana, Tomtevägen'),
  ('1f52047d', 'Ridbana, Djuptjärnsvägen'),
  ('32f10ac0', 'Ridbana, Simlomsvägen'),
  ('f79bcb4b', 'Ridbana, Bondegatan'),
  ('21cb759e', 'Ridbana, Folkparksvägen'),
  ('7c232146', 'Ridbana, Fölvägen'),
  ('f89af0bd', 'Ridbana, Bergbyvägen'),
  ('39fbfc8f', 'Ridbana, Stubberedsvägen'),
  ('9d1e896d', 'Ridbana, E 16;66')
),
cand as (
  select l.id, l.name, t.prefix from t join locations l on left(l.id::text, 8) = t.prefix and l.name = t.old_name
  where l.created_by is null and l.organisation_id is null
),
one as (select * from cand c where (select count(*) from cand c2 where c2.prefix = c.prefix) = 1),
saved as (
  insert into location_name_renames (location_id, batch, old_name, new_name)
  select id, 'street-2026-12-30c', name, regexp_replace(name, '^Ridbana', 'Travbana') from one
  returning location_id, new_name
)
update locations l set name = s.new_name from saved s where l.id = s.location_id;

with w(word, prefixes) as (values
  ('Volleybollplan', '{97a87b31,fde633b3,c84f489a,dc3f2235,d6bdcb8a}'::text[]),
  ('Beachvolleyplan', '{8c0bfef6,14a3ff22,2cd9fb03,b535c77a,a1a40920,374c62cf,e1daf409,95c56d98,4f6072ea,f91ef11a,e0aaf7a8,20e8c0c3,c0bf2464,fd51170f,aa9cd4b6,29f6623b,45577133,60b31323,9c71cade,b12b015c,e11bdedc,c40f13c2,c9a6d8ea,936f609f,980632da,9c714dbd,eaaa4dc7,8bd6bb82,55c1ef2b,7b6801c8,e72d0a16,4d0c00d7,532595c1}'::text[]),
  ('Basebollplan', '{4457134b,4c13f317,4c9db1f9,f3d06bef,3c7fd2ff,42d3c8bf,86cd3baf,a7c92680,aa68729f,b5f68701,baf65d32,cc9761e7,d7679552,deea162a,e4f571ba,f12411e7,f702c445,fce7d535,59c8188f,143893b7,27041e69,47077fab,21456b52,3b2fd57e,32180f5d,77b1c7de,7a9d5beb,00af7491,60d91456,890b3b05,6185356e,25d563ae}'::text[]),
  ('Badplats', '{3846f61b,0b4563bf,4784de13,798bd6b4,85c49462,8dea5353,9dc6f149,c2bbc186,d27f1395,dd4d871b,ecdacac5,ed8e5ad8,c81be0e3,03e351c5,8c4c6699}'::text[]),
  ('Utomhusbad', '{8930a95c,3f04e2d4,31d58809,b397b7bd,0487b6db,cd60b1e2,b9dacbd8,e5704042,0d7abbed,d3f7ad92,19135211,31873473,5c88610f,8d3cc1d5,381fbfe7}'::text[]),
  ('Simhall', '{52bbcceb,ab099a36}'::text[]),
  ('Klätterplats', '{d86b3b97,f9138f89,620990dd,8276ffe5,9868355c,b40ae63f,4974ede6,ec794b7d,f4797169,29b9111b,f6ad7aee,12c1c80e,0586964a,e7b44d9e,7f0b266e,e7ca379e,5cfe2457,7bef1693,fe67d6c9,9eceb4f8,0b5d8b5a,35839761,68b6ee62,7619580a,ecd659ad,ede1c837,bb792a04,67f1acef}'::text[]),
  ('Bågskyttebana', '{1bcfdfd1,924f6579,b70a7e77,c22aef2d,dc7434ef,6da221c5,a0ab33c1,e7dce530,2800c4cf,e4f51690,7ca047fc,eac05c49,0e7fa479,4b29e8dd,725f2685,baade5b1,e0ed3f1c,3a7fcdfe,c1a03f19,28105dd5,f89aed45,e0bb6038,7701b8e6,e508eb20,26f06c36}'::text[]),
  ('Fågelskådning', '{30461727,33ffbcd6,342f14d0,3aec2063,478c00f7,560771b8,752a907e,a96d65c9,b5dd617d,04e3efa7,48bf53dd,1a81d9f1,158f8429,eeea852d,8cd05f8b}'::text[]),
  ('Fågeltorn', '{3a89fd82,8e68e5e5,ce224daf,14106b50,d4b8fcc0,de1f0898,7e0dd190,f8483bc3}'::text[]),
  ('BMX-bana', '{1cd15657,1eea2ef5,fdfb4698,fd801481,7ab98062,5ef411e1,9983e39b,c500ecc2,0193d70d,fbb73c6d,52637318,94cbdf6c,32173b62,cdc70276,fafabdbc,e3a99d01,94bf3de7,a273d4d4,18c05526,37733660,0af0280f,765dd584}'::text[]),
  ('Fiskeplats', '{520175ad,228fe106,3ab40854,0c0c5954,c19f766e,48ba6ef6,2fb8cd14,6c4edf73,0c93c9d4,05b10d55,f5759602,ae34f383,6505ac60,9e7bd8a4,34aeccfc,86d9cd17,b5d40f48,9fb7a1a4,91a78d56,fc19ce39,f12a3522}'::text[]),
  ('Discgolfbana', '{0f8bc533,982add32,7762c068,260801c6,82dc129f,9e1b7c81,aa715e8e,2697992a,97ce1592,ee9797da,d0948a9b,5b517311,8a9cb3e3,5b4544ea,1ed937e4,2fc789e3}'::text[]),
  ('Camping', '{48422c63,2a6a3c50,4402d98f,48f2c39c,37de45ed,3de06fb2,5e1ddc52,64366132,5540dbee,ca503df0,eaecd1af,eb967749,edffc508,cc192d6c,fc70cd90}'::text[]),
  ('Parkourpark', '{126df980,2865fa1c,4859f027,5fbb6cb6,6eeb68d3,87f2750a,929f2505,bc704c43,bf1020ab,27ec5d7a,e6f8a522,fbcdbef0,bb417240}'::text[]),
  ('Bibliotek', '{5352655e,f4aec312,1772359c,2e75a018,7daa3890,89c21f7a,8f6e438d,9c517acd,aa14230f,cfee8507,763f11b7,ee221579,f80dfe68}'::text[]),
  ('Äventyrspark', '{1fd4a432,43456ae6,03d9688d,a4ff3d10,d8f5239a,de3422a9,3041cca5,2f37d1b6,38bd038d}'::text[]),
  ('Amerikansk fotbollsplan', '{56011efa,58de7ade,715e3bcd,c2200863,f5bc6a74,fa8079f3,07a554b2,51c484ea}'::text[]),
  ('Golfbana', '{e9db5e28,216ab2a9,726dfb73,7c48e60f,d5f7deb5,db5fc27c,244f0658,fc467725}'::text[]),
  ('RC-bana', '{41ef757a,c49bf5ca,5d643702,135e8b67,2296271f,32fe991f}'::text[]),
  ('Cykelled', '{38ad25e2,b71cee27,c92c1a33,42391c64,4545cf06,fd2064ce}'::text[]),
  ('Motionsspår', '{a7e91e78,9bd47f29,bbce3ebb,257e0487,6e61b41e}'::text[]),
  ('Paintballbana', '{014cada5,af27c02b,cd43baab,db614e3a,0e88ef63}'::text[]),
  ('Konstverk', '{18032768,36f9ddf5,126f16e1,29954db8,820ee5b0}'::text[]),
  ('Motocrossbana', '{b4fbb9d1,c84bc020,d8606ccc}'::text[]),
  ('Dykplats', '{8900b875,4c9bd4d7,58e37712}'::text[]),
  ('Vandringsled', '{13067053,1e4354d8}'::text[]),
  ('Museum', '{0717f9b3}'::text[]),
  ('Cricketplan', '{e74ad070}'::text[]),
  ('Bowlinghall', '{5bf26871}'::text[]),
  ('Naturreservat', '{e87c4269}'::text[])
),
vil(prefix, village) as (values ('126f16e1', 'Kattisavan')),
cand as (
  select l.id, l.name, w.word, p.prefix
  from w cross join lateral unnest(w.prefixes) as p(prefix)
  join locations l on left(l.id::text, 8) = p.prefix
  where l.status = 'active' and l.visibility = 'public' and l.created_by is null and l.organisation_id is null
    and lower(l.name) = lower(regexp_replace(trim(split_part(coalesce(l.address, ''), ',', 1)), '\s+\d+[A-Za-z]?$', ''))
    and (select array_agg(c.slug) from location_categories lc join categories c on c.id = lc.category_id where lc.location_id = l.id)
        <@ array['volleyball', 'baseball', 'swimming', 'climbing', 'archery-ranges', 'birdwatching', 'bmx', 'fishing', 'disc-golf-frisbee', 'camping', 'parkour', 'library', 'action-parks', 'amerikan-fotball', 'golf', 'rc-race-track', 'bike-trails', 'jogging-trails', 'paintball', 'public-art', 'motocross-atv-tracks', 'diving-spots', 'hiking', 'museums-free', 'cricket', 'bowling', 'nature-reserves']
    and not exists (select 1 from moderation_actions m where m.action = 'location_edited' and m.target_id = l.id and m.detail -> 'changes' ? 'name')
),
one as (
  select c.id, c.name, c.word || ', ' || coalesce((select v.village from vil v where v.prefix = c.prefix), c.name) new_name
  from cand c
  where (select count(*) from cand c2 where c2.prefix = c.prefix) = 1
),
saved as (
  insert into location_name_renames (location_id, batch, old_name, new_name)
  select id, 'street-2026-12-30c', name, new_name from one
  returning location_id, new_name
)
update locations l set name = s.new_name from saved s where l.id = s.location_id;
