-- The redesign's schema: columns and tables only, added beside what exists.
--
-- Nothing here changes what the live app (1.3.49) sees or does. Everything
-- that would — new notification types, the new reminder rules, the new life
-- cycle of an ended event — waits behind one switch, the 'redesign' row in
-- app_flags, which stays off until the redesigned app is published. The live
-- app draws any notification type it does not know as "X shared a place with
-- you", so writing new types before the new app is out would show people
-- nonsense.
--
-- What each piece is for:
--   locations.cancelled_at / cancel_reason   an event can be cancelled; the page
--                                            stays 7 days with the reason shown
--   locations.removal_reason                 why a moderator removed a place:
--                                            "does not exist" pays the reporters
--   location_shares.rsvp / rsvp_at           "I'm coming" / "I can't come"
--   lists.removed_at                         a removed list can be restored for
--                                            30 days, like places and reviews
--   feedback.audience / assigned_at /        feedback goes to one person or to all
--     returned_note / returned_at            ambassadors; whoever takes it has 24 h
--   contribution_credits                     points that must outlive what earned
--                                            them (an ended event is deleted after
--                                            30 days; a fixed report has nothing
--                                            left to count)
--   ban_appeals                              "Appeal this decision"
--   weekly_picks                             "Pick of the week", chosen on the
--                                            website; says "Ad" when paid

insert into app_flags (flag, enabled, note)
values ('redesign', false,
        'On when the redesigned app is published (0190). Gates new notification types, reminders and event life cycle.')
on conflict (flag) do nothing;

create or replace function public.redesign_live()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select enabled from app_flags where flag = 'redesign'), false);
$$;

-- Events ---------------------------------------------------------------------

alter table locations
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists removal_reason text;

alter table locations
  add constraint locations_cancel_reason_length check (cancel_reason is null or length(cancel_reason) <= 500),
  add constraint locations_removal_reason_check check (removal_reason is null or removal_reason in ('does_not_exist', 'breaks_rules', 'other'));

alter table location_shares
  add column if not exists rsvp text,
  add column if not exists rsvp_at timestamptz;

alter table location_shares
  add constraint location_shares_rsvp_check check (rsvp is null or rsvp in ('coming', 'cant'));

-- Lists ----------------------------------------------------------------------

alter table lists add column if not exists removed_at timestamptz;

-- Restrictive, so it holds whichever permissive policy let the row through:
-- a removed list is gone for everyone, its owner included, until an admin
-- restores it. The list_items, list_likes and list_saves policies all look the
-- list up, so they inherit this.
create policy "removed lists only for moderators" on lists
  as restrictive for select
  using (removed_at is null or (select is_moderator()));

-- Feedback -------------------------------------------------------------------

alter table feedback
  add column if not exists audience text not null default 'admin',
  add column if not exists assigned_at timestamptz,
  add column if not exists returned_note text,
  add column if not exists returned_at timestamptz;

alter table feedback
  add constraint feedback_audience_check check (audience in ('admin', 'ambassadors', 'person')),
  add constraint feedback_returned_note_length check (returned_note is null or length(returned_note) <= 1000);

-- Points that outlive their source ------------------------------------------

create table public.contribution_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  kind text not null check (kind in (
    'event_added', 'review', 'first_review', 'review_with_photo',
    'photo', 'first_photo', 'report_fixed', 'report_place_gone'
  )),
  -- No foreign key: the place or event this came from is usually gone.
  location_id uuid,
  city text,
  category_slugs text[] not null default '{}',
  earned_at timestamptz not null,
  credited_at timestamptz not null default now()
);

create index contribution_credits_user_idx on contribution_credits (user_id);
-- One credit per thing: a report fixed twice, or a purge run twice, pays once.
create unique index contribution_credits_once on contribution_credits (user_id, kind, location_id, earned_at);

alter table contribution_credits enable row level security;

create policy "users read own credits" on contribution_credits
  for select using (user_id = (select auth.uid()) or (select is_admin()));

grant select on public.contribution_credits to authenticated, service_role;

-- Appeals --------------------------------------------------------------------

create table public.ban_appeals (
  id uuid primary key default gen_random_uuid(),
  ban_id uuid not null references user_bans (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  message text not null check (length(btrim(message)) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  answer text check (answer is null or length(answer) <= 1000),
  answered_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

create unique index ban_appeals_one_open on ban_appeals (ban_id) where status = 'pending';
create index ban_appeals_user_idx on ban_appeals (user_id);

alter table ban_appeals enable row level security;

-- Writes go through submit_ban_appeal / answer_ban_appeal (0191).
create policy "own appeals and admins" on ban_appeals
  for select using (user_id = (select auth.uid()) or (select is_admin()));

-- answered_by is left out: only admins may see who did what (0187).
grant select (id, ban_id, user_id, message, status, answer, created_at, answered_at)
  on public.ban_appeals to authenticated;
grant select, insert, update, delete on public.ban_appeals to service_role;

-- Pick of the week -----------------------------------------------------------

create table public.weekly_picks (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  is_ad boolean not null default false,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create index weekly_picks_dates_idx on weekly_picks (starts_on, ends_on);

alter table weekly_picks enable row level security;

create policy "anyone reads picks" on weekly_picks for select using (true);
create policy "admins write picks" on weekly_picks for all
  using ((select is_admin())) with check ((select is_admin()));

grant select (id, location_id, starts_on, ends_on, is_ad, created_at) on public.weekly_picks to anon, authenticated;
grant insert, update, delete on public.weekly_picks to authenticated;
grant select, insert, update, delete on public.weekly_picks to service_role;

revoke execute on function public.redesign_live() from public, anon, authenticated;
