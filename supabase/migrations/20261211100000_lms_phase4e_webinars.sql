-- LMS Phase 4E: Webinars (creator ↔ admin), as OAS 00800, without the meeting.
--
-- A creator schedules a free live session (title, what it covers, time, length, seats, optional
-- course). It waits for approval ('pending_approval'); the admin approves it ('scheduled') or turns
-- it down with a reason the creator sees ('rejected'). Either side can cancel it before it ends
-- ('cancelled', with an optional reason). Editing is only while it waits: once approved, learners
-- may have signed up, so it can only be cancelled. Nobody approves their own webinar, except
-- Super Admin.
--
-- Pending, as decided: the meeting provider. meeting_provider / meeting_id / join_url / host_url stay
-- empty, and the pages say the join link waits for it. Learner sign-ups come with the learner pages;
-- lms_webinar_registrations is read here (who signed up), not written.

alter table public.lms_webinars
  add column if not exists decision_reason text check (decision_reason is null or length(decision_reason) <= 500),
  add column if not exists cancelled_at timestamptz;
create index if not exists lms_webinars_creator_idx on public.lms_webinars (creator_id, scheduled_at desc) where not is_deleted;
create index if not exists lms_webinars_status_idx on public.lms_webinars (status, scheduled_at) where not is_deleted;
create index if not exists lms_webinar_registrations_webinar_idx on public.lms_webinar_registrations (webinar_id) where cancelled_at is null and not is_deleted;

create or replace function private.lms_webinar_taken(p_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.lms_webinar_registrations r
  where r.webinar_id = p_id and r.cancelled_at is null and not r.is_deleted
$$;
revoke all on function private.lms_webinar_taken(uuid) from public;

-- A webinar for the pages. Never its host link.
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
    'created_at', w.created_at
  )
  from public.lms_webinars w where w.id = p_id
$$;
revoke all on function private.lms_webinar_json(uuid) from public;

create or replace function private.lms_webinar_check(p_title text, p_description text, p_at timestamptz, p_mins integer, p_seats integer)
returns void language plpgsql stable set search_path = '' as $$
begin
  if length(btrim(coalesce(p_title, ''))) not between 3 and 150 then
    raise exception 'Give the webinar a title of 3 to 150 characters.' using errcode = 'P0001';
  end if;
  if length(coalesce(p_description, '')) > 2000 then
    raise exception 'Keep what it covers to 2000 characters.' using errcode = 'P0001';
  end if;
  if coalesce(p_mins, 0) not between 15 and 240 then
    raise exception 'A webinar is 15 to 240 minutes long.' using errcode = 'P0001';
  end if;
  if coalesce(p_seats, 0) not between 1 and 1000 then
    raise exception 'Seats can be 1 to 1000.' using errcode = 'P0001';
  end if;
  if p_at is null or p_at < now() + interval '30 minutes' then
    raise exception 'Pick a time at least 30 minutes from now.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.lms_webinar_check(text, text, timestamptz, integer, integer) from public;

-- ── Creator: Webinars ───────────────────────────────────────────────────────

-- { webinars: newest first, courses: the creator's courses to link }.
create or replace function public.lms_teach_webinar_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  perform private.lms_require_menu('lms-teach-webinars');
  return jsonb_build_object(
    'webinars', coalesce((
      select jsonb_agg(private.lms_webinar_json(w.id) order by w.scheduled_at desc)
      from public.lms_webinars w where w.creator_id = me and not w.is_deleted
    ), '[]'::jsonb),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by c.title)
      from public.lms_courses c where c.creator_id = me and not c.is_deleted
    ), '[]'::jsonb)
  );
end;
$$;

-- p_id null: schedule a new one (it waits for approval). Otherwise change one that still waits.
create or replace function public.lms_teach_webinar_save(
  p_id uuid, p_title text, p_description text, p_at timestamptz, p_mins integer, p_seats integer, p_course uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w public.lms_webinars;
  new_id uuid;
  descr text := nullif(btrim(coalesce(p_description, '')), '');
begin
  perform private.lms_require_menu('lms-teach-webinars');
  if not exists (select 1 from public.staff_profiles sp where sp.user_id = me) then
    raise exception 'Only PGS staff schedule webinars.' using errcode = '42501';
  end if;
  perform private.lms_webinar_check(p_title, p_description, p_at, p_mins, p_seats);
  if p_course is not null and not exists (
    select 1 from public.lms_courses c where c.id = p_course and c.creator_id = me and not c.is_deleted
  ) then
    raise exception 'Link one of your own courses.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.lms_webinars (creator_id, course_id, title, description, scheduled_at, duration_mins, max_seats)
    values (me, p_course, btrim(p_title), descr, p_at, p_mins, p_seats)
    returning id into new_id;
    perform private.lms_audit('webinar.submitted', 'lms_webinar', new_id::text, format('Sent webinar "%s" for approval', btrim(p_title)));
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
  set title = btrim(p_title), description = descr, scheduled_at = p_at, duration_mins = p_mins, max_seats = p_seats, course_id = p_course
  where id = w.id;
  perform private.lms_audit('webinar.updated', 'lms_webinar', w.id::text, format('Changed webinar "%s"', btrim(p_title)));
  return w.id;
end;
$$;

-- Cancelling, by its creator or the admin.
create or replace function private.lms_webinar_cancel(p_id uuid, p_reason text, p_side text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.lms_webinars;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into w from public.lms_webinars
  where id = p_id and not is_deleted and (p_side = 'admin' or creator_id = auth.uid()) for update;
  if w.id is null then
    raise exception 'Webinar not found.' using errcode = 'P0002';
  end if;
  if w.status = 'cancelled' then
    raise exception 'This webinar is already cancelled.' using errcode = 'P0001';
  end if;
  if w.status = 'rejected' then
    raise exception 'This webinar was not approved, so there is nothing to cancel.' using errcode = 'P0001';
  end if;
  if now() > w.scheduled_at + make_interval(mins => w.duration_mins) then
    raise exception 'This webinar is over.' using errcode = 'P0001';
  end if;
  if length(coalesce(reason, '')) > 500 then
    raise exception 'Keep the reason to 500 characters.' using errcode = 'P0001';
  end if;
  update public.lms_webinars set status = 'cancelled', cancel_reason = reason, cancelled_at = now() where id = w.id;
  perform private.lms_audit('webinar.cancelled', 'lms_webinar', w.id::text,
    format('Cancelled webinar "%s"%s%s', w.title, case when p_side = 'admin' then ' (admin)' else '' end,
           case when reason is null then '' else ': ' || reason end));
end;
$$;
revoke all on function private.lms_webinar_cancel(uuid, text, text) from public;

create or replace function public.lms_teach_webinar_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-teach-webinars');
  perform private.lms_webinar_cancel(p_id, p_reason, 'creator');
end;
$$;

-- Who signed up (not cancelled), for the webinar's creator or the admin.
create or replace function public.lms_webinar_registrations(p_id uuid)
returns table (student_name text, pgs_code text, registered_at timestamptz, attended boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.lms_webinars w where w.id = p_id and not w.is_deleted
      and (private.has_lms_menu('lms-admin-webinars') or (w.creator_id = auth.uid() and private.has_lms_menu('lms-teach-webinars')))
  ) then
    raise exception 'Webinar not found.' using errcode = 'P0002';
  end if;
  return query
  select private.lms_student_name(r.student_id), p.pgs_code, r.registered_at, r.attended
  from public.lms_webinar_registrations r
  left join public.profiles p on p.id = r.student_id
  where r.webinar_id = p_id and r.cancelled_at is null and not r.is_deleted
  order by r.registered_at;
end;
$$;

-- ── Admin: Webinars ─────────────────────────────────────────────────────────

-- p_view: 'waiting' | 'upcoming' | 'past' | 'rejected' | 'cancelled' | 'all'.
-- Waiting and upcoming soonest first; the rest newest first. Up to 200, with each view's count.
create or replace function public.lms_admin_webinar_list(p_view text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v text := coalesce(nullif(p_view, ''), 'waiting');
begin
  perform private.lms_require_menu('lms-admin-webinars');
  if v not in ('waiting', 'upcoming', 'past', 'rejected', 'cancelled', 'all') then
    raise exception 'Unknown view.' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'webinars', coalesce((
      select jsonb_agg(private.lms_webinar_json(x.id) order by x.ord)
      from (
        select w.id,
               case when v in ('waiting', 'upcoming') then extract(epoch from w.scheduled_at) else -extract(epoch from w.scheduled_at) end as ord
        from public.lms_webinars w
        where not w.is_deleted
          and case v
                when 'waiting' then w.status = 'pending_approval'
                when 'upcoming' then w.status = 'scheduled' and now() <= w.scheduled_at + make_interval(mins => w.duration_mins)
                when 'past' then w.status = 'scheduled' and now() > w.scheduled_at + make_interval(mins => w.duration_mins)
                when 'rejected' then w.status = 'rejected'
                when 'cancelled' then w.status = 'cancelled'
                else true end
        order by 2
        limit 200
      ) x
    ), '[]'::jsonb),
    'counts', (
      select jsonb_build_object(
        'waiting', count(*) filter (where w.status = 'pending_approval'),
        'upcoming', count(*) filter (where w.status = 'scheduled' and now() <= w.scheduled_at + make_interval(mins => w.duration_mins)),
        'past', count(*) filter (where w.status = 'scheduled' and now() > w.scheduled_at + make_interval(mins => w.duration_mins)),
        'rejected', count(*) filter (where w.status = 'rejected'),
        'cancelled', count(*) filter (where w.status = 'cancelled'),
        'all', count(*))
      from public.lms_webinars w where not w.is_deleted
    )
  );
end;
$$;

-- Approve, or turn down with a reason the creator sees (at least 5 characters).
create or replace function public.lms_admin_webinar_decide(p_id uuid, p_approve boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.lms_webinars;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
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
  if coalesce(p_approve, false) then
    if now() > w.scheduled_at then
      raise exception 'This webinar''s time has passed.' using errcode = 'P0001';
    end if;
    reason := null;
  else
    reason := private.lms_clean_text(reason, 'reason', 5, 500);
  end if;
  update public.lms_webinars
  set status = case when p_approve then 'scheduled' else 'rejected' end, decision_reason = reason,
      reviewed_by = auth.uid(), reviewed_at = now()
  where id = w.id;
  perform private.lms_audit(case when p_approve then 'webinar.approved' else 'webinar.rejected' end, 'lms_webinar', w.id::text,
    format('%s webinar "%s"%s', case when p_approve then 'Approved' else 'Turned down' end, w.title,
           case when reason is null then '' else ': ' || reason end));
end;
$$;

create or replace function public.lms_admin_webinar_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-webinars');
  perform private.lms_webinar_cancel(p_id, p_reason, 'admin');
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_teach_webinar_list()',
    'public.lms_teach_webinar_save(uuid, text, text, timestamptz, integer, integer, uuid)',
    'public.lms_teach_webinar_cancel(uuid, text)',
    'public.lms_webinar_registrations(uuid)',
    'public.lms_admin_webinar_list(text)',
    'public.lms_admin_webinar_decide(uuid, boolean, text)',
    'public.lms_admin_webinar_cancel(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
