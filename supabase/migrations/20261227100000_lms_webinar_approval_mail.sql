-- Webinar emails: admins hear when a teacher sends a webinar for approval.
--
--   lms_webinar.mail_submitted → admins (Webinars menu or Super Admin; not the teacher who sent it), at once,
--   queued when the webinar is created. Skipped at send time if it was decided or withdrawn first.
-- Admin emails (submitted, created, cancelled) now also reach Super Admins, who see the menu without a tick.
-- The other emails are unchanged: created (teacher + admins, on approval), registered, 24 h / 1 h /
-- 5 min reminders, cancelled. The claim also says whether a webinar starts when approved.

-- ── Recipients: mail_submitted ──────────────────────────────────────────────

create or replace function private.lms_webinar_mail_recipients(p_webinar uuid, p_kind text, p_payload jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select * from public.lms_webinars where id = p_webinar),
  teacher as (
    select u.email::text as email, private.lms_staff_name(w.creator_id) as name, 'teacher' as role
    from w join auth.users u on u.id = w.creator_id
  ),
  -- Admins: the Webinars menu ticked, or Super Admin (who has every LMS menu without a tick).
  admins as (
    select distinct u.email::text as email, private.lms_staff_name(sp.user_id) as name, 'admin' as role
    from public.staff_profiles sp
    join auth.users u on u.id = sp.user_id
    where sp.status = 'active'
      and (
        exists (select 1 from public.staff_nav_grants g where g.user_id = sp.user_id and g.nav_key = 'lms-admin-webinars')
        or exists (
          select 1 from public.staff_role_assignments a join public.staff_roles r on r.id = a.role_id
          where a.staff_user_id = sp.user_id and a.revoked_at is null and r.key = 'super_admin'
        )
      )
  ),
  learners as (
    select u.email::text as email, private.lms_student_name(r.student_id) as name, 'student' as role
    from public.lms_webinar_registrations r
    join w on w.id = r.webinar_id
    join auth.users u on u.id = r.student_id
    where r.cancelled_at is null and not r.is_deleted
      and (p_kind <> 'mail_registered' or r.id = (p_payload ->> 'registration_id')::uuid)
  ),
  everyone as (
    select * from teacher where p_kind in ('mail_created', 'mail_24h', 'mail_1h', 'mail_5m', 'mail_cancelled')
    union all
    select * from admins where p_kind in ('mail_created', 'mail_cancelled')
    union all
    -- Waiting for approval: the admins who can approve it, not the teacher who sent it.
    select a.* from admins a where p_kind = 'mail_submitted'
      and lower(a.email) <> lower(coalesce((select t.email from teacher t), ''))
    union all
    select * from learners where p_kind in ('mail_registered', 'mail_24h', 'mail_1h', 'mail_5m', 'mail_cancelled')
  ),
  picked as (
    select distinct on (lower(e.email)) e.email, e.name, e.role
    from everyone e
    where e.email is not null and e.email <> ''
    order by lower(e.email), case e.role when 'teacher' then 1 when 'admin' then 2 else 3 end
  )
  select coalesce(jsonb_agg(jsonb_build_object('email', p.email, 'name', p.name, 'role', p.role) order by p.role, p.email), '[]'::jsonb)
  from picked p
  where not exists (
    select 1 from private.lms_webinar_mail_log l
    where l.webinar_id = p_webinar and l.kind = p_kind and lower(l.email) = lower(p.email)
  )
$$;
revoke all on function private.lms_webinar_mail_recipients(uuid, text, jsonb) from public;

-- ── Queue it when a webinar is sent for approval ────────────────────────────

create or replace function private.lms_webinar_queue_submitted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending_approval' and not new.is_deleted then
    perform private.lms_webinar_queue_mail(new.id, 'mail_submitted', new.id::text, now());
  end if;
  return new;
end;
$$;
revoke all on function private.lms_webinar_queue_submitted() from public;

drop trigger if exists lms_webinar_queue_submitted on public.lms_webinars;
create trigger lms_webinar_queue_submitted
  after insert on public.lms_webinars
  for each row execute function private.lms_webinar_queue_submitted();

-- ── Claim: also whether it starts when approved (for the email's wording) ───

create or replace function public.lms_webinar_handoff_claim(p_webinar uuid default null, p_limit integer default 10)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  with due as (
    select o.id
    from private.integration_outbox o
    where o.entity_table = 'lms_webinars' and o.event_type like 'lms\_webinar.%'
      and (p_webinar is null or o.entity_id = p_webinar::text)
      and ((o.status = 'pending' and o.run_after <= now()) or (o.status = 'processing' and o.locked_until < now()))
    order by o.run_after, o.id
    limit greatest(least(coalesce(p_limit, 10), 50), 1)
    for update skip locked
  ), claimed as (
    update private.integration_outbox o
    set status = 'processing', locked_until = now() + interval '2 minutes', attempts = o.attempts + 1, updated_at = now()
    from due
    where o.id = due.id
    returning o.id, o.event_type, o.entity_id, o.attempts, o.payload
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'job_id', c.id,
    'action', split_part(c.event_type, '.', 2),
    'attempts', c.attempts,
    'create_status', (
      select o2.status from private.integration_outbox o2
      where o2.deduplication_key = 'lms_webinar.create:' || c.entity_id
    ),
    'recipients', case when split_part(c.event_type, '.', 2) like 'mail\_%'
      then private.lms_webinar_mail_recipients(w.id, split_part(c.event_type, '.', 2), c.payload) else '[]'::jsonb end,
    'webinar', jsonb_build_object(
      'id', w.id, 'title', w.title, 'description', w.description, 'status', w.status,
      'scheduled_at', w.scheduled_at, 'duration_mins', w.duration_mins,
      'course_title', (select co.title from public.lms_courses co where co.id = w.course_id and not co.is_deleted),
      'creator_name', private.lms_staff_name(w.creator_id),
      'creator_email', (select u.email::text from auth.users u where u.id = w.creator_id),
      'presenter_zuid', (select p.zoho_zuid from private.lms_zoho_presenters p where p.staff_user_id = w.creator_id),
      'cancel_reason', w.cancel_reason,
      'starts_on_approval', w.starts_on_approval,
      'zoho_key', case when w.meeting_provider like 'zoho\_%' then w.meeting_id end,
      'start_link', w.host_url,
      'join_link', w.join_url,
      'embed_url', w.embed_url
    )
  ) order by c.id), '[]'::jsonb)
  into result
  from claimed c
  join public.lms_webinars w on w.id = c.entity_id::uuid;
  return result;
end;
$$;
