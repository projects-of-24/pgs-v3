-- LMS webinars on Zoho Meeting, with their emails.
--
-- The provider is Zoho Meeting (Zoho One), not Zoho Webinar: the teacher hosts a meeting where the
-- whiteboard, mute and co-hosts are under their control, and PGS embeds it (meetingEmbedUrl) with
-- the join link as the fallback.
--
-- Phase 1 stays in PGS. Approval creates the meeting on Zoho (the 'lms_webinar.create' job). When it
-- is created, PGS queues its emails as more jobs in the same outbox:
--   lms_webinar.mail_created     → teacher + admins, at once
--   lms_webinar.mail_registered  → the learner, when they sign up
--   lms_webinar.mail_24h / _1h / _5m → teacher + signed-up learners, at that time before the start
--   lms_webinar.mail_cancelled   → teacher + admins + signed-up learners, when an approved one is cancelled
-- Zoho Meeting's API cannot schedule reminders or invite people later, so PGS sends these (the cron
-- sweep runs them when due). Each recipient gets each email once: private.lms_webinar_mail_log.

alter table public.lms_webinars add column if not exists embed_url text;

-- Who hosts on Zoho: a teacher's Zoho user id (zuid). Without one, the organiser account hosts and
-- the teacher is added as co-host in Zoho. Filled by an admin until a screen exists.
create table if not exists private.lms_zoho_presenters (
  staff_user_id uuid primary key references public.staff_profiles(user_id) on delete cascade,
  zoho_zuid text not null check (zoho_zuid ~ '^[0-9]{3,30}$'),
  updated_at timestamptz not null default now()
);

create table if not exists private.lms_webinar_mail_log (
  webinar_id uuid not null references public.lms_webinars(id) on delete cascade,
  kind text not null,
  email text not null,
  sent_at timestamptz not null default now(),
  primary key (webinar_id, kind, email)
);

-- ── Queue ───────────────────────────────────────────────────────────────────

create or replace function private.lms_webinar_queue_mail(p_webinar uuid, p_kind text, p_key text, p_at timestamptz, p_payload jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.integration_outbox (event_type, entity_table, entity_id, deduplication_key, status, run_after, payload)
  values ('lms_webinar.' || p_kind, 'lms_webinars', p_webinar::text, 'lms_webinar.' || p_kind || ':' || p_key, 'pending', p_at, p_payload)
  on conflict (deduplication_key) do nothing
$$;
revoke all on function private.lms_webinar_queue_mail(uuid, text, text, timestamptz, jsonb) from public;

-- Approved → create on Zoho. Cancelled after approval → delete on Zoho, stop its reminders, tell everyone.
create or replace function private.lms_webinar_queue_handoff()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'scheduled' and old.status is distinct from 'scheduled' then
    insert into private.integration_outbox (event_type, entity_table, entity_id, deduplication_key, status)
    values ('lms_webinar.create', 'lms_webinars', new.id::text, 'lms_webinar.create:' || new.id::text, 'pending')
    on conflict (deduplication_key) do nothing;
  elsif new.status = 'cancelled' and old.status = 'scheduled' then
    insert into private.integration_outbox (event_type, entity_table, entity_id, deduplication_key, status)
    values ('lms_webinar.cancel', 'lms_webinars', new.id::text, 'lms_webinar.cancel:' || new.id::text, 'pending')
    on conflict (deduplication_key) do nothing;
    update private.integration_outbox
    set status = 'disabled', last_error = 'Webinar cancelled.', locked_until = null, updated_at = now()
    where entity_table = 'lms_webinars' and entity_id = new.id::text and status = 'pending'
      and event_type in ('lms_webinar.mail_created', 'lms_webinar.mail_registered', 'lms_webinar.mail_24h', 'lms_webinar.mail_1h', 'lms_webinar.mail_5m');
    perform private.lms_webinar_queue_mail(new.id, 'mail_cancelled', new.id::text, now());
  end if;
  return new;
end;
$$;

-- A learner signs up for an approved webinar → their confirmation.
create or replace function private.lms_webinar_queue_registered()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.cancelled_at is null and not new.is_deleted and exists (
    select 1 from public.lms_webinars w where w.id = new.webinar_id and w.status = 'scheduled' and not w.is_deleted
  ) then
    perform private.lms_webinar_queue_mail(new.webinar_id, 'mail_registered', new.id::text, now(), jsonb_build_object('registration_id', new.id));
  end if;
  return new;
end;
$$;
revoke all on function private.lms_webinar_queue_registered() from public;

drop trigger if exists lms_webinar_queue_registered on public.lms_webinar_registrations;
create trigger lms_webinar_queue_registered
  after insert on public.lms_webinar_registrations
  for each row execute function private.lms_webinar_queue_registered();

-- ── What the pages see ──────────────────────────────────────────────────────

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
    'handoff', private.lms_webinar_handoff(w.id),
    'created_at', w.created_at
  )
  from public.lms_webinars w where w.id = p_id
$$;
revoke all on function private.lms_webinar_json(uuid) from public;

-- ── Worker (service role only) ──────────────────────────────────────────────

-- Who an email goes to, minus those who already have it.
create or replace function private.lms_webinar_mail_recipients(p_webinar uuid, p_kind text, p_payload jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select * from public.lms_webinars where id = p_webinar),
  teacher as (
    select u.email::text as email, private.lms_staff_name(w.creator_id) as name, 'teacher' as role
    from w join auth.users u on u.id = w.creator_id
  ),
  admins as (
    select distinct u.email::text as email, private.lms_staff_name(g.user_id) as name, 'admin' as role
    from public.staff_nav_grants g
    join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
    join auth.users u on u.id = g.user_id
    where g.nav_key = 'lms-admin-webinars'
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

-- The worker's answer for one claimed job.
--   'sent'    → done. For create: p_zoho = { provider, key, join_link, start_link, embed_url }, and its emails
--               are queued. For an email: p_sent lists who got it.
--   'skipped' → nothing to do, with why.
--   'retry'   → failed (p_sent still records who got an email): again after 1m, 5m, 30m, 2h, 2h; then 'failed'.
drop function if exists public.lms_webinar_handoff_done(bigint, text, text, jsonb);
create or replace function public.lms_webinar_handoff_done(
  p_job bigint, p_outcome text, p_error text default null, p_zoho jsonb default null, p_sent text[] default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o private.integration_outbox;
  w public.lms_webinars;
  kind text;
  err text := left(nullif(btrim(coalesce(p_error, '')), ''), 500);
  offs record;
begin
  if p_outcome not in ('sent', 'skipped', 'retry') then
    raise exception 'Unknown outcome.' using errcode = 'P0001';
  end if;
  select * into o from private.integration_outbox
  where id = p_job and status = 'processing' and entity_table = 'lms_webinars' and event_type like 'lms\_webinar.%'
  for update;
  if o.id is null then
    return; -- already answered, or the lock ran out and someone else has it
  end if;
  kind := split_part(o.event_type, '.', 2);

  if kind like 'mail\_%' and p_sent is not null then
    insert into private.lms_webinar_mail_log (webinar_id, kind, email)
    select o.entity_id::uuid, kind, s from unnest(p_sent) s where s is not null and s <> ''
    on conflict do nothing;
  end if;

  if p_outcome = 'sent' then
    if kind = 'create' and p_zoho is not null then -- null: it was already on Zoho, nothing to store
      if nullif(btrim(coalesce(p_zoho ->> 'key', '')), '') is null then
        raise exception 'A created meeting needs its Zoho key.' using errcode = 'P0001';
      end if;
      update public.lms_webinars
      set meeting_provider = coalesce(nullif(p_zoho ->> 'provider', ''), 'zoho_meeting'),
          meeting_id = btrim(p_zoho ->> 'key'),
          join_url = nullif(btrim(coalesce(p_zoho ->> 'join_link', '')), ''),
          host_url = nullif(btrim(coalesce(p_zoho ->> 'start_link', '')), ''),
          embed_url = nullif(btrim(coalesce(p_zoho ->> 'embed_url', '')), ''),
          updated_at = now()
      where id = o.entity_id::uuid
      returning * into w;
      -- Its emails: created now; reminders at 24h, 1h and 5 min before, when that is still ahead.
      perform private.lms_webinar_queue_mail(w.id, 'mail_created', w.id::text, now());
      for offs in select * from (values ('mail_24h', interval '24 hours'), ('mail_1h', interval '1 hour'), ('mail_5m', interval '5 minutes')) v(k, gap) loop
        if w.scheduled_at - offs.gap > now() then
          perform private.lms_webinar_queue_mail(w.id, offs.k, w.id::text, w.scheduled_at - offs.gap);
        end if;
      end loop;
    end if;
    update private.integration_outbox
    set status = 'sent', last_error = null, locked_until = null, processed_at = now(), updated_at = now()
    where id = o.id;
  elsif p_outcome = 'skipped' then
    update private.integration_outbox
    set status = 'disabled', last_error = err, locked_until = null, processed_at = now(), updated_at = now()
    where id = o.id;
  elsif o.attempts >= 6 then
    update private.integration_outbox
    set status = 'failed', last_error = coalesce(err, 'No answer.'), locked_until = null, processed_at = now(), updated_at = now()
    where id = o.id;
  else
    update private.integration_outbox
    set status = 'pending', last_error = coalesce(err, 'No answer.'), locked_until = null, updated_at = now(),
        run_after = now() + case o.attempts when 1 then interval '1 minute' when 2 then interval '5 minutes'
                                            when 3 then interval '30 minutes' else interval '2 hours' end
    where id = o.id;
  end if;
end;
$$;

revoke all on function public.lms_webinar_handoff_claim(uuid, integer) from public, anon, authenticated;
revoke all on function public.lms_webinar_handoff_done(bigint, text, text, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.lms_webinar_handoff_claim(uuid, integer) to service_role;
grant execute on function public.lms_webinar_handoff_done(bigint, text, text, jsonb, text[]) to service_role;
