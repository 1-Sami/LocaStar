-- 0188: the badges on a person's picture (owner, 2026-12-20)
--
-- Up to three small achievement badges sit on the gold ring of a profile
-- picture, under the Ambassador seal in importance. NULL means "not chosen":
-- the app and website then show the person's three highest earned badges.
-- Once someone picks, this is their list, and an empty list means none.
--
-- Public like the rest of a profile's display: public profile pages will show
-- them. Nothing here checks that a badge is earned. The rules for earning live
-- in TypeScript (packages/shared/src/achievements.ts), so whatever draws the
-- badges filters this list against the person's real counts, and a hand-made
-- write of an unearned badge simply never shows.

alter table public.profiles add column featured_badges text[];

alter table public.profiles add constraint profiles_featured_badges_shape check (
  featured_badges is null
  or (cardinality(featured_badges) <= 3
      and array_to_string(featured_badges, ',') ~ '^([a-zA-Z]{2,40}(:[1-3])?)?(,[a-zA-Z]{2,40}(:[1-3])?)*$')
);

-- profiles has column-level SELECT grants since 0066; a new column needs its own.
grant select (featured_badges) on public.profiles to anon, authenticated;

create or replace function public.set_featured_badges(p_keys text[])
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  cleaned text[];
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select coalesce(array_agg(k order by first_seen), '{}')
    into cleaned
    from (select k, min(ord) as first_seen
            from unnest(coalesce(p_keys, '{}')) with ordinality as u(k, ord)
           group by k) d;
  if cardinality(cleaned) > 3 then
    raise exception 'At most three badges' using errcode = '22023';
  end if;
  update profiles set featured_badges = cleaned where id = auth.uid();
  return cleaned;
end;
$$;

revoke execute on function public.set_featured_badges(text[]) from public, anon;
grant execute on function public.set_featured_badges(text[]) to authenticated;
