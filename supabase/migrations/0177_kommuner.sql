-- Sweden's 290 kommuner, and which one every place is in.
--
-- For the kommun pages agreed with the owner on 2026-12-17: one automatic
-- page per kommun listing every public place inside its borders, whoever runs
-- it. Nobody owns or edits these pages; organisation accounts, planned
-- separately, will only ever manage their own places.
--
-- The borders are OpenStreetMap's (admin_level=7, each carrying its SCB
-- kommunkod), fetched once through the public Overpass API on 2026-12-17 —
-- same licence (ODbL) and same attribution as the place data itself.
-- Lantmäteriet publishes the same borders free, but its download needs a
-- Geotorget login. Each border way was simplified once (Douglas-Peucker,
-- ~10 m) before upload, so a border two kommuner share stays identical on
-- both sides: 276,744 points became 77,428, enough to tell which side of a
-- line a playground is on and small enough to keep (about 1.5 MB).
--
-- Outer rings and holes were built separately (ST_Polygonize per role, then
-- difference). One ST_BuildArea over all of them looked right and was not:
-- a relation listing the same ring twice made the second a hole in the first,
-- and Luleå, Boden, Tranemo and Ulricehamn came out with no area at all.
--
-- The upload went through a temporary table, kommun_upload, guarded by a
-- one-off token (the outlines were too large to pass any other way); it is
-- dropped at the end of this migration. This file records what was done to
-- the uploaded rows; replaying it needs the same upload first.

create table public.kommuner (
  code text primary key check (code ~ '^\d{4}$'),
  /** "Huddinge" — the short name, for headings and the index. */
  name text not null,
  /** "Huddinge kommun", "Göteborgs Stad" — what the kommun calls itself. */
  official_name text not null,
  slug text not null unique,
  lan_code text not null check (lan_code ~ '^\d{2}$'),
  lan_name_sv text not null,
  lan_name_en text not null,
  geom geometry(MultiPolygon, 4326) not null
);
create index kommuner_geom_idx on public.kommuner using gist (geom);

alter table public.kommuner enable row level security;
create policy "kommuner are public" on public.kommuner for select using (true);
-- Every column except the outline: nothing on the site draws it, and it is
-- the one column that would make a careless select heavy.
grant select (code, name, official_name, slug, lan_code, lan_name_sv, lan_name_en)
  on public.kommuner to anon, authenticated;

create or replace function pg_temp.area_of(w text) returns geometry
language sql as $$
  select ST_Union(d.geom)
  from ST_Dump((select ST_Polygonize(array[ST_UnaryUnion(ST_GeomFromText(w, 4326))]))) d
$$;

insert into public.kommuner (code, name, official_name, slug, lan_code, lan_name_sv, lan_name_en, geom)
select
  u.code,
  u.name,
  u.official_name,
  -- Håbo and Habo would both be "habo"; the one in Uppsala län takes the
  -- older spelling of å.
  case when u.code = '0305' then 'haabo'
       else trim(both '-' from regexp_replace(translate(lower(u.name), 'åäöéüæø', 'aaoeuao'), '[^a-z0-9]+', '-', 'g'))
  end,
  left(u.code, 2),
  l.sv,
  l.en,
  ST_Multi(ST_CollectionExtract(ST_MakeValid(
    case when u.inner_wkt is null then pg_temp.area_of(u.wkt)
         else ST_Difference(pg_temp.area_of(u.wkt), coalesce(pg_temp.area_of(u.inner_wkt), 'GEOMETRYCOLLECTION EMPTY'::geometry))
    end), 3))
from public.kommun_upload u
join (values
  ('01', 'Stockholms län', 'Stockholm County'),
  ('03', 'Uppsala län', 'Uppsala County'),
  ('04', 'Södermanlands län', 'Södermanland County'),
  ('05', 'Östergötlands län', 'Östergötland County'),
  ('06', 'Jönköpings län', 'Jönköping County'),
  ('07', 'Kronobergs län', 'Kronoberg County'),
  ('08', 'Kalmar län', 'Kalmar County'),
  ('09', 'Gotlands län', 'Gotland County'),
  ('10', 'Blekinge län', 'Blekinge County'),
  ('12', 'Skåne län', 'Skåne County'),
  ('13', 'Hallands län', 'Halland County'),
  ('14', 'Västra Götalands län', 'Västra Götaland County'),
  ('17', 'Värmlands län', 'Värmland County'),
  ('18', 'Örebro län', 'Örebro County'),
  ('19', 'Västmanlands län', 'Västmanland County'),
  ('20', 'Dalarnas län', 'Dalarna County'),
  ('21', 'Gävleborgs län', 'Gävleborg County'),
  ('22', 'Västernorrlands län', 'Västernorrland County'),
  ('23', 'Jämtlands län', 'Jämtland County'),
  ('24', 'Västerbottens län', 'Västerbotten County'),
  ('25', 'Norrbottens län', 'Norrbotten County')
) as l(code, sv, en) on l.code = left(u.code, 2);

drop table public.kommun_upload;

/* ------------------------------------------------------------ the places -- */

alter table public.locations add column if not exists kommun_code text references public.kommuner (code);
create index if not exists locations_kommun_idx on public.locations (kommun_code);

/*
 * Which kommun a point is in. Inside a border first; failing that the nearest
 * kommun within 10 km, for a pin dropped on a jetty or just over a simplified
 * shoreline. Further than that is not in Sweden and gets no kommun.
 */
create or replace function public.kommun_for_point(p geography)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select code from kommuner where ST_Contains(geom, p::geometry) limit 1),
    (select code from kommuner
      where ST_DWithin(geom::geography, p, 10000)
      order by geom <-> p::geometry
      limit 1)
  );
$$;
revoke execute on function public.kommun_for_point(geography) from public, anon, authenticated;

/*
 * Kept right by the database, never by a screen: worked out from the pin on
 * every insert and whenever the pin moves, and put back if anyone writes the
 * column directly. Named so it runs after restrict_creator_location_update,
 * which may itself put the pin back.
 */
create or replace function public.set_location_kommun()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT'
     or new.geom is distinct from old.geom
     or new.kommun_code is distinct from old.kommun_code then
    new.kommun_code := kommun_for_point(new.geom);
  end if;
  return new;
end;
$$;
revoke execute on function public.set_location_kommun() from public, anon, authenticated;

drop trigger if exists locations_set_kommun on public.locations;
create trigger locations_set_kommun
before insert or update on public.locations
for each row execute function public.set_location_kommun();

update public.locations set kommun_code = public.kommun_for_point(geom);

/* log_location_edited() as in 0176, with kommun_code ignored: it follows the pin. */
create or replace function public.log_location_edited()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ignored constant text[] := array[
    'id', 'geom', 'search_text', 'avg_rating', 'review_count', 'status', 'removed_at', 'kommun_code'
  ];
  before_row jsonb := to_jsonb(old);
  after_row jsonb := to_jsonb(new);
  changes jsonb := '{}'::jsonb;
  col text;
begin
  if coalesce(current_setting('locastar.rating_refresh', true), 'off') = 'on'
     or coalesce(current_setting('locastar.account_delete', true), 'off') = 'on'
     or auth.uid() is null
     or auth.uid() = old.created_by
     or (old.visibility = 'private' and is_event_cohost(old.id)) then
    return new;
  end if;

  for col in select key from jsonb_each(after_row) loop
    if not (col = any (ignored)) and before_row -> col is distinct from after_row -> col then
      changes := changes || jsonb_build_object(
        col, jsonb_build_object('from', before_row -> col, 'to', after_row -> col)
      );
    end if;
  end loop;

  if changes = '{}'::jsonb then
    return new;
  end if;

  perform log_moderation_action(
    'location_edited', 'location', new.id,
    jsonb_build_object('name', new.name, 'changes', changes)
  );
  return new;
end;
$$;

/* ------------------------------------------------------- for the pages -- */

/*
 * Every kommun with how many public places it has, for the index and the
 * sitemap. The filters repeat what RLS gives a signed-out reader, so the
 * number is the same whoever asks: public, active, published.
 */
create or replace function public.kommun_place_counts()
returns table (
  code text, name text, official_name text, slug text,
  lan_code text, lan_name_sv text, lan_name_en text, places bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select k.code, k.name, k.official_name, k.slug, k.lan_code, k.lan_name_sv, k.lan_name_en,
         count(l.id)
  from kommuner k
  left join locations l
    on l.kommun_code = k.code
   and l.visibility = 'public'
   and l.status = 'active'
   and l.publish_at <= now()
  group by k.code
  order by k.lan_code, k.name;
$$;

/* One kommun's categories with their counts, for the chips on its page. */
create or replace function public.kommun_category_counts(kommun text)
returns table (slug text, name text, places bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select c.slug, c.name, count(distinct l.id)
  from locations l
  join location_categories lc on lc.location_id = l.id
  join categories c on c.id = lc.category_id
  where l.kommun_code = kommun
    and l.visibility = 'public'
    and l.status = 'active'
    and l.publish_at <= now()
  group by c.slug, c.name
  order by count(distinct l.id) desc, c.name;
$$;

revoke execute on function public.kommun_place_counts() from public;
revoke execute on function public.kommun_category_counts(text) from public;
grant execute on function public.kommun_place_counts() to anon, authenticated;
grant execute on function public.kommun_category_counts(text) to anon, authenticated;
