-- Who sent a piece of feedback back to the admins. send_feedback_to_admin
-- clears assigned_to, so without this the admin reads the note with no idea
-- whom to ask about it (mockup: "sami sent it back: ..."). Admins only ever
-- see it: ambassadors cannot read rows whose audience is 'admin'.
alter table public.feedback
  add column returned_by uuid references public.profiles(id) on delete set null;

create or replace function public.send_feedback_to_admin(p_feedback uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if note is null then
    raise exception 'Write what the admin needs to know' using errcode = '22023';
  end if;
  update feedback
  set audience = 'admin', assigned_to = null, assigned_at = null,
      returned_note = mask_contact_details(left(note, 1000)), returned_at = now(),
      returned_by = auth.uid()
  where id = p_feedback and assigned_to = auth.uid() and done_at is null;
  if not found then
    raise exception 'You do not have it' using errcode = '42501';
  end if;
end;
$function$;

create or replace function public.route_feedback(p_feedback uuid, p_person uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_person is not null and not exists (
    select 1 from profiles where id = p_person and role in ('superuser', 'admin')
  ) then
    raise exception 'Choose an ambassador' using errcode = '22023';
  end if;

  update feedback
  set audience = case when p_person is null then 'ambassadors' else 'person' end,
      assigned_to = p_person,
      assigned_at = case when p_person is null then null else now() end,
      returned_note = null, returned_at = null, returned_by = null
  where id = p_feedback and done_at is null;
  if not found then
    raise exception 'No open feedback' using errcode = 'P0002';
  end if;
end;
$function$;

revoke execute on function public.send_feedback_to_admin(uuid, text) from public, anon;
revoke execute on function public.route_feedback(uuid, uuid) from public, anon;
grant execute on function public.send_feedback_to_admin(uuid, text) to authenticated;
grant execute on function public.route_feedback(uuid, uuid) to authenticated;
