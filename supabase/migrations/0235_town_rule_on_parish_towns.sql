-- The town rule (0234) run once over existing places whose town is not a
-- real town or village near them (owner, 2026-12-30): the "parish" towns
-- (Indals-Liden, Borgsjö, Falu, "Grans sameby"...). Old values are kept in
-- location_city_corrections. Real villages and islands stay (Käringön,
-- Vemdalsskalet, Vindön, Sannäs; Fittja is a known suburb), and
-- "Göteborgs Stad" becomes Göteborg everywhere, as the owner asked.
--
-- Also here: the function as tuned after 0234 — the municipality's official
-- name ("Göteborgs Stad", "Botkyrka kommun") stands for its short name.

create or replace function public.town_for_place(p_geom geography, p_kommun text, p_city text, p_name text, p_address text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  g geometry := p_geom::geometry;
  v_kname text;
  v_official text;
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_own text;
  v_to text;
  v_doubtful boolean := false;
  v_post text;
  v_in_tat boolean := false;
  a record;
begin
  if g is null or p_kommun is null or not exists (select 1 from town_areas) then
    return p_city;
  end if;
  select name, regexp_replace(coalesce(official_name, name), ' (kommun|stad)$', '', 'i')
    into v_kname, v_official from kommuner where code = p_kommun;
  if v_kname is null then return p_city; end if;

  -- The municipality's official name stands for its short name ("Göteborgs
  -- Stad" -> Göteborg, owner); that is a real town only where a tätort has it.
  if lower(v_city) = lower(v_official)
     or lower(v_city) = (select lower(official_name) from kommuner where code = p_kommun) then
    v_city := v_kname;
  end if;

  -- A given town that is real, near and in the same municipality stays.
  if v_city is not null then
    v_to := town_real_name(v_city, g, p_kommun);
    if v_to is not null then return v_to; end if;
  end if;

  -- 1. A town or village in the place's own name. The municipality's own name
  --    there proves nothing ("Malung-Sälens IP").
  v_own := coalesce(p_name, '');
  v_own := regexp_replace(v_own, regexp_replace(v_official, '([.*+?^${}()|\[\]\\])', '\\\1', 'g'), ' ', 'gi');
  v_own := regexp_replace(v_own, regexp_replace(v_kname, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || 's?', ' ', 'gi');
  select n into v_to from (
    select x as n from town_areas ta, unnest(ta.parts) x
     where ta.kommun_code = p_kommun and ta.geom && ST_Expand(g, 0.15)
       and ST_DWithin(ta.geom::geography, g::geography, 5000)
    union
    select tp.name from town_points tp
     where tp.kommun_code = p_kommun and tp.geom && ST_Expand(g, 0.15)
       and ST_DWithin(tp.geom::geography, g::geography, 5000)
  ) c
  where length(n) >= 4
    and v_own ~* ('(^|[^[:alpha:]])' || regexp_replace(n, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '([^[:alpha:]]|$)')
  order by length(n) desc limit 1;

  -- 2 and 3. Inside a tätort.
  if v_to is null then
    select * into a from town_areas ta
     where ta.kind = 't' and ST_Contains(ta.geom, g)
     order by (ta.kommun_code = p_kommun) desc limit 1;
    v_in_tat := found;
    if v_in_tat and a.kommun_code = p_kommun then
      v_to := town_pick_part(a.parts, g, v_kname, p_name);
    elsif v_in_tat then
      select tp.name into v_to from town_points tp
       where tp.kommun_code = p_kommun
         and (tp.kind in ('town', 'suburb', 'village') or (tp.known and tp.kind = 'neighbourhood'))
         and tp.geom && ST_Expand(g, 0.08)
         and ST_DWithin(tp.geom::geography, g::geography, 2500)
       order by tp.geom::geography <-> g::geography limit 1;
    end if;
  end if;

  -- 4. Inside a småort.
  if v_to is null and not v_in_tat then
    select ta.name into v_to from town_areas ta
     where ta.kind = 's' and ta.kommun_code = p_kommun and ST_Contains(ta.geom, g) limit 1;
    v_doubtful := v_to is not null;
  end if;

  -- 5. A tätort of the same municipality within 2 km.
  if v_to is null and not v_in_tat then
    select town_pick_part(ta.parts, g, v_kname, p_name) into v_to from town_areas ta
     where ta.kind = 't' and ta.kommun_code = p_kommun and ta.geom && ST_Expand(g, 0.06)
       and ST_DWithin(ta.geom::geography, g::geography, 2000)
     order by ST_Distance(ta.geom::geography, g::geography) limit 1;
    v_doubtful := v_to is not null;
  end if;

  -- The address's post town settles the doubtful ones when it is a real place.
  if v_doubtful then
    v_post := btrim(substring(coalesce(p_address, '') from '\d{3} ?\d{2} ([^,\d]+)$'));
    if v_post is not null and lower(v_post) <> lower(v_kname) then
      v_post := town_real_name(v_post, g, p_kommun);
      if v_post is not null then v_to := v_post; end if;
    end if;
  end if;

  return coalesce(v_to, v_kname);
end;
$$;

with t as (
  select l.id, l.city, l.address,
         case when l.city = 'Göteborgs Stad' then 'Göteborg'
              else town_for_place(l.geom, l.kommun_code, l.city, l.name, l.address) end as new_city
    from locations l join kommuner k on k.code = l.kommun_code
   where l.status = 'active' and l.visibility = 'public'
     and nullif(btrim(l.city), '') is not null
     and lower(btrim(l.city)) <> lower(k.name)
     and not exists (select 1 from town_areas a, unnest(a.parts) x
                      where a.kind = 't' and a.kommun_code = l.kommun_code and lower(x) = lower(btrim(l.city)))
     and not exists (select 1 from town_points p
                      where p.kind in ('city', 'town', 'village', 'suburb') and lower(p.name) = lower(btrim(l.city))
                        and p.geom && ST_Expand(l.geom::geometry, 0.15) and ST_DWithin(p.geom::geography, l.geom, 5000))
), saved as (
  insert into location_city_corrections (location_id, old_city, new_city, old_address, new_address, reason)
  select id, city, new_city, address, address, 'town rule 0235' from t where new_city is distinct from city
  returning location_id, new_city
)
update locations l set city = s.new_city from saved s where l.id = s.location_id;
