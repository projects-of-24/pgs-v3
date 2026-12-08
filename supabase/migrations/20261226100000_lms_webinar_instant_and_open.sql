-- Webinars: instant meetings, and opening the Zoho meeting from the boards.
--
-- 1. Instant: the creator can ask for a webinar that starts as soon as it is approved (save with
--    p_at null). While it waits, scheduled_at is a placeholder; approving sets it to now plus two
--    minutes, so the Zoho meeting is created at once and the teacher can start it straight away.
-- 2. Open: lms_webinar_open_link gives the teacher their Zoho start link (host) and an admin the
--    join link (participant), for an approved webinar on Zoho that is not over. No time window.
--    The route redirects to it, so the link never sits in a page.

alter table public.lms_webinars
  add column if not exists starts_on_approval boolean not null default false;

-- ── Creator: save (p_at null = start when approved) ─────────────────────────

create or replace function public.lms_teach_webinar_save(
  p_id uuid, p_title text, p_description text, p_at timestamptz, p_mins integer, p_seats integer, p_course uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w public.lms_webinars;
  new_id uuid;
  descr text := nullif(btrim(coalesce(p_description, '')), '');
  instant boolean := p_at is null;
  -- An instant webinar's time is set when it is approved; until then a placeholder passes the checks.
  at_time timestamptz := coalesce(p_at, date_trunc('minute', now()) + interval '1 hour');
begin
  perform private.lms_require_menu('lms-teach-webinars');
  if not exists (select 1 from public.staff_profiles sp where sp.user_id = me) then
    raise exception 'Only PGS staff schedule webinars.' using errcode = '42501';
  end if;
  perform private.lms_webinar_check(p_title, p_description, at_time, p_mins, p_seats);
  if p_course is not null and not exists (
    select 1 from public.lms_courses c where c.id = p_course and c.creator_id = me and not c.is_deleted
  ) then
    raise exception 'Link one of your own courses.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.lms_webinars (creator_id, course_id, title, description, scheduled_at, duration_mins, max_seats, starts_on_approval)
    values (me, p_course, btrim(p_title), descr, at_time, p_mins, p_seats, instant)
    returning id into new_id;
    perform private.lms_audit('webinar.submitted', 'lms_webinar', new_id::text,
      format('Sent webinar "%s" for approval%s', btrim(p_title), case when instant then ' (starts when approved)' else '' end));
    return new_id;
  end if;
  select * into w from public.lms_webinars where id = p_id and creator_id = me and not is_deleted for update;
  if w.id is null then
    raise exception 'Webinar not found.' using errcode = 'P0002';
  end if;
  if w.status <> 'pending_approval' then
    raise exception 'Only a webinar waiting for approval can be changed.' using errcode = 'P0001';
  end if;
  update public.lms_webinars
  set title = btrim(p_title), description = descr, scheduled_at = at_time, duration_mins = p_mins, max_seats = p_seats,
      course_id = p_course, starts_on_approval = instant
  where id = w.id;
  perform private.lms_audit('webinar.updated', 'lms_webinar', w.id::text, format('Changed webinar "%s"', btrim(p_title)));
  return w.id;
end;
$$;

-- ── Admin: approve (an instant webinar starts now) ──────────────────────────

create or replace function public.lms_admin_webinar_decide(p_id uuid, p_approve boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.lms_webinars;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  at_time timestamptz;
begin
  perform private.lms_require_menu('lms-admin-webinars');
  select * into w from public.lms_webinars where id = p_id and not is_deleted for update;
  if w.id is null then
    raise exception 'Webinar not found.' using errcode = 'P0002';
  end if;
  if w.status <> 'pending_approval' then
    raise exception 'This webinar was already decided.' using errcode = 'P0001';
  end if;
  if w.creator_id = auth.uid() and not private.lms_is_super_admin() then
    raise exception 'Someone else approves your own webinar.' using errcode = '42501';
  end if;
  at_time := w.scheduled_at;
  if coalesce(p_approve, false) then
    if w.starts_on_approval then
      -- Two minutes ahead: Zoho takes a start in the future, to the minute.
      at_time := date_trunc('minute', now()) + interval '2 minutes';
    elsif now() > w.scheduled_at then
      raise exception 'This webinar''s time has passed.' using errcode = 'P0001';
    end if;
    reason := null;
  else
    reason := private.lms_clean_text(reason, 'reason', 5, 500);
  end if;
  update public.lms_webinars
  set status = case when p_approve then 'scheduled' else 'rejected' end, decision_reason = reason,
      scheduled_at = at_time, reviewed_by = auth.uid(), reviewed_at = now()
  where id = w.id;
  perform private.lms_audit(case when p_approve then 'webinar.approved' else 'webinar.rejected' end, 'lms_webinar', w.id::text,
    format('%s webinar "%s"%s', case when p_approve then 'Approved' else 'Turned down' end, w.title,
           case when reason is null then '' else ': ' || reason end)
    || case when p_approve and w.starts_on_approval then ' (starts now)' else '' end);
end;
$$;

-- ── Open the meeting: teacher hosts, admin joins ────────────────────────────

create or replace function public.lms_webinar_open_link(p_id uuid, p_side text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  w public.lms_webinars;
  link text;
begin
  if p_side = 'teach' then
    perform private.lms_require_menu('lms-teach-webinars');
    select * into w from public.lms_webinars where id = p_id and creator_id = auth.uid() and not is_deleted;
  elsif p_side = 'admin' then
    perform private.lms_require_menu('lms-admin-webinars');
    select * into w from public.lms_webinars where id = p_id and not is_deleted;
  else
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  if w.id is null then
    raise exception 'Webinar not found.' using errcode = 'P0002';
  end if;
  if w.status <> 'scheduled' then
    raise exception 'Only an approved webinar can be opened.' using errcode = 'P0001';
  end if;
  if now() > w.scheduled_at + make_interval(mins => w.duration_mins) then
    raise exception 'This webinar is over.' using errcode = 'P0001';
  end if;
  -- The teacher hosts with the start link; an admin checks it as a participant.
  link := case when p_side = 'teach' then w.host_url else w.join_url end;
  if link is null or w.meeting_id is null then
    raise exception 'It is not on Zoho Meeting yet. Try again in a minute.' using errcode = 'P0001';
  end if;
  return link;
end;
$$;
revoke all on function public.lms_webinar_open_link(uuid, text) from public, anon;
grant execute on function public.lms_webinar_open_link(uuid, text) to authenticated;

-- ── What the pages see: two more flags, still no links ──────────────────────

create or replace function private.lms_webinar_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', w.id, 'title', w.title, 'description', w.description, 'status', w.status,
    'scheduled_at', w.scheduled_at, 'duration_mins', w.duration_mins,
    'ends_at', w.scheduled_at + make_interval(mins => w.duration_mins),
    'over', now() > w.scheduled_at + make_interval(mins => w.duration_mins),
    'max_seats', w.max_seats, 'registered', private.lms_webinar_taken(w.id),
    'seats_left', greatest(coalesce(w.max_seats, 0) - private.lms_webinar_taken(w.id), 0),
    'course_id', w.course_id, 'course_title', (select c.title from public.lms_courses c where c.id = w.course_id and not c.is_deleted),
    'creator_id', w.creator_id, 'creator_name', private.lms_staff_name(w.creator_id),
    'decision_reason', w.decision_reason, 'reviewed_at', w.reviewed_at,
    'reviewed_name', case when w.reviewed_by is null then null else private.lms_staff_name(w.reviewed_by) end,
    'cancel_reason', w.cancel_reason, 'cancelled_at', w.cancelled_at,
    'meeting_ready', w.join_url is not null,
    'on_zoho', w.meeting_provider like 'zoho\_%' and w.meeting_id is not null,
    'starts_on_approval', w.starts_on_approval,
    'can_open', w.status = 'scheduled' and w.meeting_id is not null and w.join_url is not null
                and now() <= w.scheduled_at + make_interval(mins => w.duration_mins),
    'handoff', private.lms_webinar_handoff(w.id),
    'created_at', w.created_at
  )
  from public.lms_webinars w where w.id = p_id
$$;
revoke all on function private.lms_webinar_json(uuid) from public;
