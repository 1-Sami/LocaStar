-- Numbered lists: the owner chooses the order of the places in a list.
--
-- Until now a list was shown newest first, by added_at. The order is now a
-- column of its own, so dragging a place never rewrites when it was added.
--
-- Rules (owner, 2026-12-29):
--   * Lists that exist today keep the order they show today (newest first).
--   * A new place comes last.
--   * Only the owner can change the order — enforced here, not only in the app.
--   * An older app still orders by added_at and knows nothing of this column.
--     It can open, rename and remove without harming the order: a removal
--     leaves a gap, and gaps do not matter because the screen numbers the
--     places it shows, 1, 2, 3, not the stored values. A place it adds goes
--     last through the trigger below, which ignores whatever the client sends.

alter table public.list_items add column sort_order integer;

update public.list_items li
set sort_order = r.rn
from (
  select id, row_number() over (partition by list_id order by added_at desc, id) as rn
  from public.list_items
) r
where li.id = r.id;

alter table public.list_items alter column sort_order set not null;

create index list_items_list_id_sort_order_idx on public.list_items (list_id, sort_order);

-- Always last, whatever the client sent: a client choosing its own number on
-- insert could otherwise jump a place to the top of a list from an old screen.
-- SECURITY DEFINER so max() sees every row of the list, also ones the caller
-- could not read (a place retired since it was added still holds its slot).
create or replace function public.list_items_put_last()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.sort_order := coalesce(
    (select max(li.sort_order) from public.list_items li where li.list_id = new.list_id),
    0
  ) + 1;
  return new;
end;
$$;

revoke execute on function public.list_items_put_last() from public, anon, authenticated;

create trigger list_items_put_last
before insert on public.list_items
for each row execute function public.list_items_put_last();

-- Saves a new order. p_location_ids is the order the owner sees; any place of
-- the list not in it (one the app could not show, or one added from another
-- phone a moment ago) follows after, in the order it had.
--
-- SECURITY INVOKER on purpose: the UPDATE policy on list_items ("users update
-- own list items": owner, not banned) still decides. The explicit check is
-- there so a refused call says so instead of updating nothing and reporting
-- success.
create or replace function public.reorder_list_items(p_list_id uuid, p_location_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null
     or public.is_banned()
     or not exists (select 1 from public.lists l where l.id = p_list_id and l.user_id = auth.uid()) then
    raise exception 'Only the owner can change the order of this list' using errcode = '42501';
  end if;

  update public.list_items li
  set sort_order = r.rn
  from (
    select li2.id,
           row_number() over (order by g.ord nulls last, li2.sort_order, li2.added_at desc) as rn
    from public.list_items li2
    -- distinct on: a location sent twice would otherwise match its row twice.
    left join (
      select distinct on (u.location_id) u.location_id, u.ord
      from unnest(p_location_ids) with ordinality as u(location_id, ord)
      order by u.location_id, u.ord
    ) g on g.location_id = li2.location_id
    where li2.list_id = p_list_id
  ) r
  where li.id = r.id
    and li.sort_order is distinct from r.rn;
end;
$$;

revoke execute on function public.reorder_list_items(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_list_items(uuid, uuid[]) to authenticated;
