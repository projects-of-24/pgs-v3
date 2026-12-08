-- LMS webinars: handoff to Zoho Webinar (teacher + admin side).
--
-- Phase 1 stays in PGS: a creator schedules, the admin approves or turns down, either side cancels.
-- Phase 2 is Zoho Webinar. The handoff between them is a job in private.integration_outbox:
--   approved  (status → 'scheduled')             → 'lms_webinar.create'  → the webinar is made on Zoho
--   cancelled (status 'scheduled' → 'cancelled') → 'lms_webinar.cancel'  → the webinar is deleted on Zoho
-- One job per webinar per action (deduplication_key), so a retry never makes a second one.
-- The server worker (service role) claims due jobs, calls Zoho and reports back; it retries with
-- backoff, then gives up as 'failed' and the admin card offers Retry.
--
-- Zoho's ids land in the columns phase 1 kept empty for the provider:
--   meeting_provider 'zoho_webinar' · meeting_id = webinarKey · join_url = registrationLink · host_url = startLink.
-- None of them is ever sent to the pages (lms_webinar_json gives only on_zoho and the handoff state).
-- Learner registrations (handoff B) come with the learner pages.

alter table private.integration_outbox
  add column if not exists payload jsonb not null default '{}'::jsonb,
  add column if not exists run_after timestamptz not null default now(),
  add column if not exists locked_until timestamptz,
  add column if not exists processed_at timestamptz;
create index if not exists integration_outbox_due_idx
  on private.integration_outbox (event_type, run_after) where status in ('pending', 'processing');
create index if not exists integration_outbox_entity_idx
  on private.integration_outbox (entity_table, entity_id);

-- ── Queue: the status change is the trigger, so every path (creator, admin, Super Admin) hands off ──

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
  end if;
  return new;
end;
$$;
revoke all on function private.lms_webinar_queue_handoff() from public;

drop trigger if exists lms_webinar_queue_handoff on public.lms_webinars;
create trigger lms_webinar_queue_handoff
  after update of status on public.lms_webinars
  for each row execute function private.lms_webinar_queue_handoff();

-- Webinars approved before this migration, still to come, go to Zoho too.
insert into private.integration_outbox (event_type, entity_table, entity_id, deduplication_key, status)
select 'lms_webinar.create', 'lms_webinars', w.id::text, 'lms_webinar.create:' || w.id::text, 'pending'
from public.lms_webinars w
where not w.is_deleted and w.status = 'scheduled' and w.meeting_id is null
  and now() < w.scheduled_at + make_interval(mins => w.duration_mins)
on conflict (deduplication_key) do nothing;

-- ── What the pages see ──────────────────────────────────────────────────────

-- The latest handoff of a webinar: { action: create|cancel, status, attempts, error, at } or null.
create or replace function private.lms_webinar_handoff(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'action', split_part(o.event_type, '.', 2), 'status', o.status, 'attempts', o.attempts,
    'error', o.last_error, 'at', o.processed_at)
  from private.integration_outbox o
  where o.entity_table = 'lms_webinars' and o.entity_id = p_id::text
    and o.event_type in ('lms_webinar.create', 'lms_webinar.cancel')
  order by o.id desc
  limit 1
$$;
revoke all on function private.lms_webinar_handoff(uuid) from public;

-- As in phase 4E, plus on_zoho and handoff. Still never a Zoho link.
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
    'on_zoho', w.meeting_provider = 'zoho_webinar' and w.meeting_id is not null,
    'handoff', private.lms_webinar_handoff(w.id),
    'created_at', w.created_at
  )
  from public.lms_webinars w where w.id = p_id
$$;
revoke all on function private.lms_webinar_json(uuid) from public;

-- ── Worker (service role only) ──────────────────────────────────────────────

-- Claims due handoff jobs (one webinar, or the oldest due), locks them for 2 minutes, and returns
-- what the worker needs to call Zoho.
create or replace function public.lms_webinar_handoff_claim(p_webinar uuid default null, p_limit integer default 10)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  with due as (
    select o.id
    from private.integration_outbox o
    where o.event_type in ('lms_webinar.create', 'lms_webinar.cancel')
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
    returning o.id, o.event_type, o.entity_id, o.attempts
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'job_id', c.id,
    'action', split_part(c.event_type, '.', 2),
    'attempts', c.attempts,
    'create_status', (
      select o2.status from private.integration_outbox o2
      where o2.deduplication_key = 'lms_webinar.create:' || c.entity_id
    ),
    'webinar', jsonb_build_object(
      'id', w.id, 'title', w.title, 'description', w.description, 'status', w.status,
      'scheduled_at', w.scheduled_at, 'duration_mins', w.duration_mins,
      'course_title', (select co.title from public.lms_courses co where co.id = w.course_id and not co.is_deleted),
      'creator_name', private.lms_staff_name(w.creator_id),
      'creator_email', (select u.email::text from auth.users u where u.id = w.creator_id),
      'zoho_webinar_key', case when w.meeting_provider = 'zoho_webinar' then w.meeting_id end
    )
  ) order by c.id), '[]'::jsonb)
  into result
  from claimed c
  join public.lms_webinars w on w.id = c.entity_id::uuid;
  return result;
end;
$$;

-- The worker's answer for one claimed job.
--   p_outcome 'sent'    → done (for create, p_zoho = { webinar_key, registration_link, start_link })
--   p_outcome 'skipped' → nothing to do (e.g. cancelled before it reached Zoho), with why
--   p_outcome 'retry'   → it failed: try again after 1m, 5m, 30m, 2h, 2h; after 6 tries 'failed'
create or replace function public.lms_webinar_handoff_done(p_job bigint, p_outcome text, p_error text default null, p_zoho jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o private.integration_outbox;
  err text := left(nullif(btrim(coalesce(p_error, '')), ''), 500);
begin
  if p_outcome not in ('sent', 'skipped', 'retry') then
    raise exception 'Unknown outcome.' using errcode = 'P0001';
  end if;
  select * into o from private.integration_outbox
  where id = p_job and status = 'processing' and event_type in ('lms_webinar.create', 'lms_webinar.cancel')
  for update;
  if o.id is null then
    return; -- already answered, or the lock ran out and someone else has it
  end if;

  if p_outcome = 'sent' then
    if o.event_type = 'lms_webinar.create' then
      if nullif(btrim(coalesce(p_zoho ->> 'webinar_key', '')), '') is null then
        raise exception 'A created webinar needs its Zoho key.' using errcode = 'P0001';
      end if;
      update public.lms_webinars
      set meeting_provider = 'zoho_webinar',
          meeting_id = btrim(p_zoho ->> 'webinar_key'),
          join_url = nullif(btrim(coalesce(p_zoho ->> 'registration_link', '')), ''),
          host_url = nullif(btrim(coalesce(p_zoho ->> 'start_link', '')), ''),
          updated_at = now()
      where id = o.entity_id::uuid;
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
    set status = 'failed', last_error = coalesce(err, 'Zoho did not answer.'), locked_until = null, processed_at = now(), updated_at = now()
    where id = o.id;
  else
    update private.integration_outbox
    set status = 'pending', last_error = coalesce(err, 'Zoho did not answer.'), locked_until = null, updated_at = now(),
        run_after = now() + case o.attempts when 1 then interval '1 minute' when 2 then interval '5 minutes'
                                            when 3 then interval '30 minutes' else interval '2 hours' end
    where id = o.id;
  end if;
end;
$$;

revoke all on function public.lms_webinar_handoff_claim(uuid, integer) from public, anon, authenticated;
revoke all on function public.lms_webinar_handoff_done(bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.lms_webinar_handoff_claim(uuid, integer) to service_role;
grant execute on function public.lms_webinar_handoff_done(bigint, text, text, jsonb) to service_role;

-- ── Admin: Retry ────────────────────────────────────────────────────────────

-- Sends a webinar's failed (or waiting) handoff again now, with a fresh set of tries.
create or replace function public.lms_admin_webinar_handoff_retry(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.lms_webinars;
begin
  perform private.lms_require_menu('lms-admin-webinars');
  select * into w from public.lms_webinars where id = p_id and not is_deleted;
  if w.id is null then
    raise exception 'Webinar not found.' using errcode = 'P0002';
  end if;
  update private.integration_outbox
  set status = 'pending', attempts = 0, run_after = now(), locked_until = null, updated_at = now()
  where entity_table = 'lms_webinars' and entity_id = p_id::text
    and event_type in ('lms_webinar.create', 'lms_webinar.cancel')
    and status in ('failed', 'pending');
  if not found then
    raise exception 'Nothing is waiting to go to Zoho for this webinar.' using errcode = 'P0001';
  end if;
  perform private.lms_audit('webinar.zoho_retry', 'lms_webinar', w.id::text, format('Sent webinar "%s" to Zoho again', w.title));
end;
$$;
revoke all on function public.lms_admin_webinar_handoff_retry(uuid) from public, anon;
grant execute on function public.lms_admin_webinar_handoff_retry(uuid) to authenticated;
