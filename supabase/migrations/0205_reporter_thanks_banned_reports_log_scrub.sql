-- Three of the owner's answers from 2026-12-28.
--
-- 1. Banned people may report again, but earn no points while banned.
--    A banned person's report already hides nothing: the three hold triggers
--    skip a reporter who is banned (is_banned(new.reporter_id)), so this does
--    not hand a banned account a way to take other people's photos and
--    reviews down. It waits for a moderator like any other report.
--
-- 2. The reporter is thanked after Remove and Warn, not only after Correct
--    it, with one text for both so it never reveals that someone was warned.
--    Sent only when the points were actually paid, because the text says so.
--    Behind the flag 'report_upheld_notice' until the app that can show it
--    is published (the live app would print it as an unknown row), and its
--    push only once the push sender knows the type.
--
-- 3. A deleted account leaves no ID behind in the moderation log. The log
--    held no names, but it did hold the account's ID: as the target of
--    warnings, bans and role changes, and inside the details (author,
--    uploader_id, creator, admin_user_id, owner_id). The delete-account page
--    says the log is no longer linked to you, and this is what makes it true.

-- 1 ---------------------------------------------------------------------------

alter policy "authenticated users file location reports" on public.location_reports
  with check (auth.uid() = reporter_id);
alter policy "authenticated users file reports" on public.review_reports
  with check (auth.uid() = reporter_id);
alter policy "authenticated users file list reports" on public.list_reports
  with check (auth.uid() = reporter_id);

-- 2 ---------------------------------------------------------------------------

insert into public.app_flags (flag, enabled, note)
values ('report_upheld_notice', false,
        'Thank the reporter after Remove/Warn (0205). Turn on when the app that renders report_upheld is live.')
on conflict (flag) do nothing;

create or replace function public.credit_right_report()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  target uuid;
  author uuid;
  loc_id uuid;
  paid int;
  -- resolved_by is written by the client in the direct-update path, so the
  -- caller's own id is the one to trust; the fallback covers internal jobs.
  handler uuid := coalesce(auth.uid(), new.resolved_by);
begin
  if old.status <> 'open' or new.status <> 'actioned' or new.reporter_id is null
     or new.resolution_action is null
     or new.resolution_action not in ('fixed', 'removed', 'warned', 'hidden') then
    return new;
  end if;

  -- No points while banned (owner, 2026-12-28). is_user_banned, not
  -- is_banned: the caller here is the moderator, not the reporter.
  if is_user_banned(new.reporter_id) then
    return new;
  end if;

  if tg_table_name = 'location_reports' then
    loc_id := new.location_id;
    if new.location_photo_id is not null then
      target := new.location_photo_id;
      select p.user_id into author from location_photos p where p.id = new.location_photo_id;
    else
      target := new.location_id;
      select l.created_by into author from locations l where l.id = new.location_id;
    end if;
  elsif tg_table_name = 'review_reports' then
    -- A review photo has no owner of its own: it is the review author's.
    select r.user_id, r.location_id into author, loc_id from reviews r where r.id = new.review_id;
    target := coalesce(new.review_photo_id, new.review_id);
  else
    select li.user_id into author from lists li where li.id = new.list_id;
    target := new.list_id;
  end if;

  if new.reporter_id = author or new.reporter_id = handler then
    return new;
  end if;

  insert into contribution_credits
    (user_id, kind, location_id, city, category_slugs, earned_at, report_target)
  select new.reporter_id,
         case when new.resolution_action = 'fixed' then 'report_fixed' else 'report_upheld' end,
         l.id, l.city,
         coalesce(array(select c.slug from location_categories lc join categories c on c.id = lc.category_id
                        where lc.location_id = l.id), '{}'),
         now(), target
  from (select 1) one
  left join locations l on l.id = loc_id
  on conflict do nothing;
  get diagnostics paid = row_count;

  -- Correct it already thanks the reporter (mark_report_fixed).
  if paid > 0 and new.resolution_action <> 'fixed'
     and coalesce((select enabled from app_flags where flag = 'report_upheld_notice'), false) then
    insert into notifications (user_id, type, payload)
    select new.reporter_id, 'report_upheld',
           jsonb_build_object('location_id', l.id, 'location_name', l.name)
    from (select 1) one
    left join locations l on l.id = loc_id;
  end if;

  return new;
end;
$function$;

revoke execute on function public.credit_right_report() from public, anon, authenticated;

create or replace function public.claim_pending_notification_pushes()
returns table(push_token text, platform text, type text, payload jsonb, locale text)
language sql
security definer
set search_path to 'public'
as $function$
  with claimed as (
    update notifications
    set pushed_at = now()
    where pushed_at is null
      and (type in ('friend_request', 'friend_accepted', 'share', 'list_share', 'role_granted', 'role_invite', 'cohost_invite')
           or (redesign_live() and type in ('event_cancelled', 'event_changed', 'event_handed_over', 'list_lost',
                                           'report_fixed', 'claim_answered', 'appeal_answered', 'ban_suggestion_answered'))
           or (type = 'report_upheld'
               and coalesce((select enabled from app_flags where flag = 'report_upheld_notice'), false)))
      and read_at is null
    returning id, user_id, type, payload
  )
  -- `private` lets the sender word a share of a private event as an invitation.
  select dt.token, dt.platform, c.type,
         c.payload || case when l.id is not null then jsonb_build_object('private', l.visibility = 'private') else '{}'::jsonb end,
         coalesce(p.locale, 'en')
  from claimed c
  join profiles p on p.id = c.user_id
  join device_tokens dt on dt.user_id = c.user_id
  left join locations l on c.type = 'share' and l.id = (c.payload ->> 'location_id')::uuid;
$function$;

-- 3 ---------------------------------------------------------------------------

create or replace function public.scrub_deleted_account_from_log()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  quoted text := '"' || old.id::text || '"';
begin
  update moderation_actions set target_id = null
  where target_type = 'user' and target_id = old.id;

  -- Every place the ID sits inside the details becomes null, whatever the
  -- key, so a key added later is covered without a change here.
  update moderation_actions
  set detail = replace(detail::text, quoted, 'null')::jsonb
  where detail::text like '%' || old.id::text || '%';

  return old;
end;
$function$;

revoke execute on function public.scrub_deleted_account_from_log() from public, anon, authenticated;

create trigger profiles_scrub_from_log
  after delete on public.profiles
  for each row execute function public.scrub_deleted_account_from_log();
