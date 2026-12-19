-- 0186: the red dot on the website counts everything waiting (owner, 2026-12-19)
--
-- "Anything the user gets a notification on in their profile page should be
-- notified in the profile." my_attention_count (0185) counted unread
-- notifications and organisation invitations only, so a report reaching an
-- admin, or a friend request, put nothing on the picture in the header.
--
-- my_attention() returns the parts as well as the total, so the header can
-- link straight to whatever is waiting and the account page can put the
-- moderation number on its Moderation button. my_attention_count stays, as
-- the total of the same thing, so nothing that still calls it disagrees.
--
-- A friend request also arrives as a notification (0058): the larger of the
-- two is counted, not the sum, or one request would count twice while unread.
-- The app's Profile tab uses the same rule (v1.3.42).

create or replace function public.my_attention()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with parts as (
    select
      (select count(*) from notifications n
        where n.user_id = auth.uid() and n.read_at is null) as notifications,
      (select count(*) from friendships f
        where f.recipient_id = auth.uid() and f.status = 'pending') as friend_requests,
      (select count(*) from organisation_members m
        where m.user_id = auth.uid() and m.removed_at is null and m.accepted_at is null) as org_invites,
      case when is_moderator() then
          (select count(*) from location_reports where status = 'open')
        + (select count(*) from review_reports where status = 'open')
        + (select count(*) from list_reports where status = 'open')
        + case when is_admin() then
              (select count(*) from business_claims where status = 'pending')
            + (select count(*) from organisation_place_requests where status = 'pending')
          else 0 end
      else 0 end as moderation,
      -- The organisation account's Reviews section: last 30 days, no reply yet.
      (select count(*) from reviews r
        join locations l on l.id = r.location_id
        join organisation_members m
          on m.organisation_id = l.organisation_id
         and m.user_id = auth.uid() and m.role = 'admin'
         and m.removed_at is null and m.accepted_at is not null
        left join organisation_review_replies x on x.review_id = r.id and x.removed_at is null
        where r.removed_at is null and r.status = 'visible'
          and r.created_at >= now() - interval '30 days'
          and x.review_id is null) as org_reviews
  )
  select jsonb_build_object(
    'notifications', notifications,
    'friendRequests', friend_requests,
    'orgInvites', org_invites,
    'moderation', moderation,
    'orgReviews', org_reviews,
    'total', greatest(notifications, friend_requests) + org_invites + moderation + org_reviews
  )
  from parts;
$$;

create or replace function public.my_attention_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (public.my_attention() ->> 'total')::integer;
$$;

revoke execute on function public.my_attention() from public, anon;
grant execute on function public.my_attention() to authenticated;
