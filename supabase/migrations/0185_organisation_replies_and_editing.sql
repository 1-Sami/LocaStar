-- Organisation accounts, round two (owner's change list, 2026-12-19).
--
-- 1. LocaStar admins can edit an organisation after creating it: name,
--    address, type, kommun, description, website. Until now only the plan,
--    members and places could change, so a typo in a name was permanent.
-- 2. Admins can see which email address each member signs in with and whether
--    it has been confirmed — needed now that LocaStar creates the shared
--    account itself and sends the activation link (create-organisation-account).
-- 3. An organisation may answer a review of one of its places, once, in public,
--    under the review. It can never remove or change the review — that is the
--    line that keeps organisation accounts honest — but it can say its piece.
-- 4. Reviews of an organisation's places from the last N days, for the
--    account's "Reviews" section, with any reply already given.
-- 5. One number for the red dot on the profile button: unread notifications
--    plus organisation invitations waiting for an answer (those are not
--    notification rows, so the old count missed them).

------------------------------------------------------------------------------
-- 1. Editing an organisation
------------------------------------------------------------------------------

create or replace function public.admin_update_organisation(
  p_org uuid, p_name text, p_slug text, p_kind text, p_kommun_code text,
  p_description text, p_website text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old organisations%rowtype;
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_old from organisations where id = p_org for update;
  if not found then
    raise exception 'No such organisation';
  end if;

  update organisations
     set name = btrim(p_name),
         slug = lower(btrim(p_slug)),
         kind = coalesce(nullif(p_kind, ''), v_old.kind),
         kommun_code = nullif(p_kommun_code, ''),
         description = nullif(btrim(p_description), ''),
         website = nullif(btrim(p_website), '')
   where id = p_org;

  perform log_moderation_action('organisation_updated', 'organisation', p_org,
    jsonb_build_object('name', v_old.name, 'slug', v_old.slug, 'kind', v_old.kind,
                       'kommun_code', v_old.kommun_code));
end;
$$;

------------------------------------------------------------------------------
-- 2. Member sign-in addresses, for LocaStar admins only
------------------------------------------------------------------------------

create or replace function public.admin_organisation_accounts(p_org uuid)
returns table (
  user_id uuid, username text, role text, email text, email_confirmed boolean,
  last_sign_in_at timestamptz, accepted boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.username, m.role, u.email::text,
           (u.email_confirmed_at is not null), u.last_sign_in_at,
           (m.accepted_at is not null)
    from organisation_members m
    join profiles p on p.id = m.user_id
    left join auth.users u on u.id = m.user_id
    where m.organisation_id = p_org and m.removed_at is null
    order by (m.role = 'admin') desc, p.username;
end;
$$;

------------------------------------------------------------------------------
-- 3. Replies to reviews
------------------------------------------------------------------------------

create table public.organisation_review_replies (
  review_id        uuid primary key references public.reviews(id) on delete cascade,
  organisation_id  uuid not null references public.organisations(id) on delete cascade,
  author_id        uuid references public.profiles(id) on delete set null,
  body             text not null check (length(btrim(body)) between 1 and 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  removed_at       timestamptz,
  removed_by_moderator boolean not null default false
);
create index organisation_review_replies_org_idx on public.organisation_review_replies (organisation_id);

alter table public.organisation_review_replies enable row level security;

-- Public, like the reviews they answer. Who wrote it stays private: the
-- reply speaks for the organisation, and the activity log names the person.
create policy "replies are public" on public.organisation_review_replies
  for select using (removed_at is null);

revoke all on public.organisation_review_replies from anon, authenticated;
grant select (review_id, organisation_id, body, created_at, updated_at, removed_at)
  on public.organisation_review_replies to anon, authenticated;
grant all on public.organisation_review_replies to service_role;

-- Write or rewrite the organisation's reply. Anyone who may manage the place
-- (its admin, or staff while the plan runs). A reply a moderator took down
-- stays down: the organisation cannot simply post it again.
create or replace function public.org_reply_to_review(p_review uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
  v_location uuid;
  v_existing organisation_review_replies%rowtype;
begin
  select l.organisation_id, l.id into v_org, v_location
  from reviews r join locations l on l.id = r.location_id
  where r.id = p_review and r.removed_at is null and r.status = 'visible';
  if v_org is null or not org_may_manage(v_org) or is_banned() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_body is null or length(btrim(p_body)) = 0 then
    raise exception 'Write a reply first';
  end if;
  if length(btrim(p_body)) > 1000 then
    raise exception 'A reply can be at most 1000 characters';
  end if;

  select * into v_existing from organisation_review_replies where review_id = p_review;
  if found and v_existing.removed_by_moderator then
    raise exception 'A LocaStar moderator removed this reply';
  end if;

  insert into organisation_review_replies (review_id, organisation_id, author_id, body)
  values (p_review, v_org, auth.uid(), btrim(p_body))
  on conflict (review_id) do update
    set body = excluded.body, author_id = excluded.author_id,
        organisation_id = excluded.organisation_id,
        updated_at = now(), removed_at = null;

  perform log_moderation_action('review_reply_saved', 'review', p_review,
    jsonb_build_object('location_id', v_location, 'organisation_id', v_org,
                       'before', v_existing.body));
end;
$$;

-- Take a reply down. The organisation removes its own; a moderator removes
-- anyone's, and then it stays removed.
create or replace function public.remove_review_reply(p_review uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reply organisation_review_replies%rowtype;
  v_mod boolean := is_moderator();
begin
  select * into v_reply from organisation_review_replies where review_id = p_review and removed_at is null;
  if not found then
    return;
  end if;
  if not (v_mod or (org_may_manage(v_reply.organisation_id) and not is_banned())) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update organisation_review_replies
     set removed_at = now(),
         removed_by_moderator = v_mod and not org_may_manage(v_reply.organisation_id)
   where review_id = p_review;
  perform log_moderation_action('review_reply_removed', 'review', p_review,
    jsonb_build_object('organisation_id', v_reply.organisation_id, 'body', v_reply.body));
end;
$$;

------------------------------------------------------------------------------
-- 4. Recent reviews of an organisation's places
------------------------------------------------------------------------------

create or replace function public.org_recent_reviews(p_org uuid, p_days integer default 30)
returns table (
  review_id uuid, location_id uuid, location_name text, rating integer, title text, body text,
  created_at timestamptz, reviewer_username text, reply_body text, reply_updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (is_admin() or is_org_member(p_org)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select r.id, l.id, l.name, r.rating::integer, r.title, r.body, r.created_at, p.username,
           x.body, x.updated_at
    from reviews r
    join locations l on l.id = r.location_id
    left join profiles p on p.id = r.user_id
    left join organisation_review_replies x on x.review_id = r.id and x.removed_at is null
    where l.organisation_id = p_org
      and r.removed_at is null and r.status = 'visible'
      and r.created_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
    order by r.created_at desc
    limit 200;
end;
$$;

------------------------------------------------------------------------------
-- 5. The red dot
------------------------------------------------------------------------------

create or replace function public.my_attention_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (
    (select count(*) from notifications n where n.user_id = auth.uid() and n.read_at is null)
    + (select count(*) from organisation_members m
       where m.user_id = auth.uid() and m.removed_at is null and m.accepted_at is null)
  )::integer;
$$;

------------------------------------------------------------------------------
-- Who may call what
------------------------------------------------------------------------------

revoke execute on function public.admin_update_organisation(uuid, text, text, text, text, text, text) from public, anon;
revoke execute on function public.admin_organisation_accounts(uuid) from public, anon;
revoke execute on function public.org_reply_to_review(uuid, text) from public, anon;
revoke execute on function public.remove_review_reply(uuid) from public, anon;
revoke execute on function public.org_recent_reviews(uuid, integer) from public, anon;
revoke execute on function public.my_attention_count() from public, anon;

grant execute on function public.admin_update_organisation(uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.admin_organisation_accounts(uuid) to authenticated;
grant execute on function public.org_reply_to_review(uuid, text) to authenticated;
grant execute on function public.remove_review_reply(uuid) to authenticated;
grant execute on function public.org_recent_reviews(uuid, integer) to authenticated;
grant execute on function public.my_attention_count() to authenticated;
