-- Like counts that do not say who liked (owner, 2026-12-28).
--
-- list_likes and review_likes are readable row by row, by anyone, signed in
-- or not: the app and website never show who liked something, but the rows
-- carry user_id and profiles are public, so anyone asking the API directly
-- can see it. The app counts likes by reading those rows, so the rows cannot
-- be locked until the app and website ask for counts instead.
--
-- Step 1 of 3 (this file): the counts, as two functions. Step 2: the app and
-- website use them (next release). Step 3, asked separately once almost
-- everyone has that app: SELECT on the two tables narrowed to your own likes.
--
-- Counts only for what the caller may see anyway: a public list, your own,
-- or one shared with you; a visible review. Each call is capped so it cannot
-- be used to sweep the whole table in one go.

create or replace function public.list_like_summary(p_list_ids uuid[])
returns table(list_id uuid, likes integer, liked_by_me boolean)
language sql
stable security definer
set search_path to 'public'
as $function$
  select l.id,
         count(ll.user_id)::int,
         coalesce(bool_or(ll.user_id = auth.uid()), false)
  from lists l
  left join list_likes ll on ll.list_id = l.id
  where l.id = any(p_list_ids[1:500])
    and (l.is_public
         or l.user_id = (select auth.uid())
         or exists (select 1 from list_shares s where s.list_id = l.id and s.recipient_id = (select auth.uid())))
  group by l.id;
$function$;

create or replace function public.review_like_counts(p_review_ids uuid[])
returns table(review_id uuid, likes integer)
language sql
stable security definer
set search_path to 'public'
as $function$
  select r.id, count(rl.user_id)::int
  from reviews r
  left join review_likes rl on rl.review_id = r.id
  where r.id = any(p_review_ids[1:500])
    and r.status = 'visible'
  group by r.id;
$function$;

revoke execute on function public.list_like_summary(uuid[]) from public;
revoke execute on function public.review_like_counts(uuid[]) from public;
grant execute on function public.list_like_summary(uuid[]) to anon, authenticated;
grant execute on function public.review_like_counts(uuid[]) to anon, authenticated;
