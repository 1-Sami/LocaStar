-- The redesign's tiered badges are named with a digit (pioneer1, mapmaker2,
-- onARoll3: 18 of the 37), but the shape check from the first badge system
-- allowed letters only, so choosing one for your picture failed with an error
-- on the first test build. Same rule otherwise: at most three, an optional
-- :1-3 tier suffix kept for the old keys still stored on some rows.
alter table public.profiles
  drop constraint profiles_featured_badges_shape,
  add constraint profiles_featured_badges_shape check (
    featured_badges is null
    or (
      cardinality(featured_badges) <= 3
      and array_to_string(featured_badges, ',') ~ '^([a-zA-Z][a-zA-Z0-9]{1,39}(:[1-3])?)?(,[a-zA-Z][a-zA-Z0-9]{1,39}(:[1-3])?)*$'
    )
  );
