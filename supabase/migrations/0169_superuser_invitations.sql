-- Becoming a Superuser is now something you are asked, not something done to you.
--
-- The owner's request (2026-12-09): an Admin picks someone — from the new
-- statistics page, typically — and sends an invitation by email and in the
-- app; the person accepts or declines. Until now an Admin set the role
-- directly and the person found out afterwards from a "You're now a
-- Superuser" notification (0052). Setting it directly still works for Admins;
-- the invitation is the friendlier way in, and the one the People pages offer.
--
-- Accepting is the hard part. prevent_self_role_change (0042) silently puts
-- the old role back whenever anyone but an Admin changes a role — the
-- "BEFORE trigger reverts a permitted write and reports success" trap in
-- CLAUDE.md. The accepting person is, by definition, not an Admin. So the
-- trigger gets one narrow exception: the change goes through when the row is
-- the caller's own, and a transaction-local setting names an invitation that
-- is pending, is theirs, and is for exactly the role being set. Only
-- respond_to_role_invitation() sets that, and only after checking the same
-- things; and an invitation can only be created by an Admin. So the setting
-- alone opens nothing.

create table if not exists public.role_invitations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- Superuser is the only role worth asking about. Admin is staff, Partner is
  -- an organisation's shared login; neither is offered to a member.
  role public.user_role not null default 'superuser' check (role = 'superuser'),
  invited_by uuid references public.profiles(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  emailed_at timestamptz
);

-- One open invitation per person: a second would be two notifications asking
-- the same question.
create unique index if not exists role_invitations_one_pending
  on public.role_invitations (user_id) where status = 'pending';

alter table public.role_invitations enable row level security;

create policy "invitees and admins read invitations" on public.role_invitations
  for select using (user_id = (select auth.uid()) or (select is_admin()));

-- Read through RLS; every write goes through the functions below, which is
-- why there is no insert, update or delete policy and no write grant.
grant select on public.role_invitations to authenticated;
revoke all on public.role_invitations from anon;

/* Banned right now, for someone other than the caller. */
create or replace function public.is_user_banned(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from user_bans b
    where b.user_id = target
      and b.status in ('pending', 'active')
      and (b.expires_at is null or b.expires_at > now())
  );
$$;
revoke execute on function public.is_user_banned(uuid) from public, anon, authenticated;

/* An Admin asks someone to become a Superuser. Returns the invitation. */
create or replace function public.invite_to_superuser(target uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  target_role user_role;
  inviter_name text;
  invitation uuid;
begin
  if not is_admin() then
    raise exception 'Only admins can invite people to roles' using errcode = '42501';
  end if;

  select role into target_role from profiles where id = target;
  if not found then
    raise exception 'That account does not exist';
  end if;
  if target_role <> 'user' then
    raise exception 'Only a regular member can be invited (this account is %)', target_role;
  end if;
  if is_user_banned(target) then
    raise exception 'This account is banned';
  end if;
  if exists (select 1 from role_invitations where user_id = target and status = 'pending') then
    raise exception 'An invitation is already waiting for an answer';
  end if;

  insert into role_invitations (user_id, invited_by)
  values (target, auth.uid())
  returning id into invitation;

  select coalesce(username, display_name, 'LocaStar') into inviter_name
  from profiles where id = auth.uid();

  insert into notifications (user_id, type, payload)
  values (target, 'role_invite', jsonb_build_object(
    'invitation_id', invitation,
    'role', 'superuser',
    'sender_name', inviter_name
  ));

  perform log_moderation_action('role_invited', 'user', target, jsonb_build_object('to', 'superuser'));
  return invitation;
end;
$$;

/* An Admin takes back an invitation nobody has answered. */
create or replace function public.withdraw_role_invitation(invitation uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  invitee uuid;
begin
  if not is_admin() then
    raise exception 'Only admins can withdraw invitations' using errcode = '42501';
  end if;

  update role_invitations
  set status = 'withdrawn', responded_at = now()
  where id = invitation and status = 'pending'
  returning user_id into invitee;
  if invitee is null then
    raise exception 'This invitation is no longer open';
  end if;

  -- A question that can no longer be answered should not sit in their list.
  delete from notifications
  where user_id = invitee and type = 'role_invite' and payload->>'invitation_id' = invitation::text;

  perform log_moderation_action('role_invitation_withdrawn', 'user', invitee, jsonb_build_object('to', 'superuser'));
end;
$$;

/*
 * The invited person answers. Returns the invitation's new status.
 *
 * Accepting changes their own role, through the narrow door in
 * prevent_self_role_change below; the existing triggers then log it
 * (log_role_change) and send the "You're now a Superuser" welcome (0052),
 * exactly as an Admin's direct change would.
 */
create or replace function public.respond_to_role_invitation(invitation uuid, accept boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  inv role_invitations;
  now_role user_role;
begin
  select * into inv from role_invitations
  where id = invitation and user_id = auth.uid() and status = 'pending'
  for update;
  if not found then
    raise exception 'This invitation is no longer open';
  end if;

  if accept then
    if is_banned() then
      raise exception 'A banned account cannot take on a role';
    end if;
    perform set_config('locastar.role_invitation', inv.id::text, true);
    update profiles set role = inv.role where id = auth.uid();
    perform set_config('locastar.role_invitation', '', true);

    -- The trigger reverts silently when it refuses, so check rather than trust.
    select role into now_role from profiles where id = auth.uid();
    if now_role is distinct from inv.role then
      raise exception 'The role could not be changed';
    end if;
  else
    perform log_moderation_action('role_invitation_declined', 'user', auth.uid(), jsonb_build_object('to', inv.role));
  end if;

  update role_invitations
  set status = case when accept then 'accepted' else 'declined' end, responded_at = now()
  where id = inv.id;

  delete from notifications
  where user_id = auth.uid() and type = 'role_invite' and payload->>'invitation_id' = inv.id::text;

  return case when accept then 'accepted' else 'declined' end;
end;
$$;

-- anon and authenticated keep EXECUTE on a new SECURITY DEFINER function
-- unless it is revoked by name; revoking from public alone is not enough.
revoke execute on function public.invite_to_superuser(uuid) from public, anon;
revoke execute on function public.withdraw_role_invitation(uuid) from public, anon;
revoke execute on function public.respond_to_role_invitation(uuid, boolean) from public, anon;
grant execute on function public.invite_to_superuser(uuid) to authenticated;
grant execute on function public.withdraw_role_invitation(uuid) to authenticated;
grant execute on function public.respond_to_role_invitation(uuid, boolean) to authenticated;

/* The one exception to "only Admins change roles", described at the top. */
create or replace function public.prevent_self_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not is_admin()
     and not (
       auth.uid() = old.id
       and exists (
         select 1 from role_invitations ri
         where ri.id::text = current_setting('locastar.role_invitation', true)
           and ri.user_id = old.id
           and ri.status = 'pending'
           and ri.role = new.role
       )
     ) then
    new.role := old.role;
  end if;

  if auth.uid() is not null and auth.uid() <> old.id and is_admin() then
    new.id := old.id;
    new.username := old.username;
    new.display_name := old.display_name;
    new.avatar_url := old.avatar_url;
    new.bio := old.bio;
    new.locale := old.locale;
    new.theme_preference := old.theme_preference;
    new.notification_preferences := old.notification_preferences;
    new.created_at := old.created_at;
  end if;

  return new;
end;
$$;

/* A role taken up by accepting an invitation says so in the log. */
create or replace function public.log_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    perform log_moderation_action('role_changed', 'user', new.id,
      jsonb_build_object('from', old.role, 'to', new.role)
      || case
           when nullif(current_setting('locastar.role_invitation', true), '') is not null
             then jsonb_build_object('note', 'accepted an invitation')
           else '{}'::jsonb
         end);
  end if;
  return new;
end;
$$;

/* The invitation gets a push, like every other notification addressed to a person. */
create or replace function public.claim_pending_notification_pushes()
returns table(push_token text, platform text, type text, payload jsonb, locale text)
language sql
security definer
set search_path = public
as $$
  with claimed as (
    update notifications
    set pushed_at = now()
    where pushed_at is null
      and type in ('friend_request', 'friend_accepted', 'share', 'list_share', 'role_granted', 'role_invite')
      -- A push that arrives after the recipient has already read the
      -- notification in-app (opened the app between the trigger firing and
      -- this sweep picking it up) tells them nothing they don't know.
      and read_at is null
    returning id, user_id, type, payload
  )
  select dt.token, dt.platform, c.type, c.payload, coalesce(p.locale, 'en')
  from claimed c
  join profiles p on p.id = c.user_id
  join device_tokens dt on dt.user_id = c.user_id;
$$;

/*
 * For the invitation email, which needs an address no client can be trusted
 * to supply. Called by the send-role-invitation edge function with the
 * service role; nobody else may run it.
 */
create or replace function public.role_invitation_for_email(invitation uuid)
returns table(email text, inviter text, locale text)
language sql
stable
security definer
set search_path = public, auth
as $$
  select u.email::text, coalesce(inv_by.username, inv_by.display_name, 'LocaStar'), coalesce(p.locale, 'en')
  from role_invitations ri
  join auth.users u on u.id = ri.user_id
  join profiles p on p.id = ri.user_id
  left join profiles inv_by on inv_by.id = ri.invited_by
  where ri.id = invitation and ri.status = 'pending' and ri.emailed_at is null;
$$;
revoke execute on function public.role_invitation_for_email(uuid) from public, anon, authenticated;
grant execute on function public.role_invitation_for_email(uuid) to service_role;
