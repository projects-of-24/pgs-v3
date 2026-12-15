-- Quick Call: "Set Up a Quick Call" buttons open a popup with the Zoho Bookings calendar (approved design, 15 Dec 2026).
--
-- 1. public.call_leads: one row per quick call request. Anonymous visitors type name, email and phone;
--    a logged-in Standard student's row is filled from their profile (student_id set). Premium students get none.
--    The Zoho CRM lead (Lead_Source QUICK CALL) is made only once a slot is booked; a row that never books stays
--    with booked = false and is shown in Leads → Quick call as "Not booked".
-- 2. public.call_bookings: every booked call, saved from the Zoho Bookings webhook (booking_id is unique, so the
--    same booking is never saved twice). Only the server writes. The Super Admin reads every booking at
--    /ops/booking-calls; a student may read their own, without host_start_url and raw_payload.
-- 3. The popup words: a 'quick-call' row in popup_content_not_loggedin, popup_content_loggedin and
--    popup_content_premium, with the parts only this popup has (src/features/popups/quick-call-text.ts).

-- 1. ── call_leads ──────────────────────────────────────────────────────────
create table public.call_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  audience varchar(10) not null check (audience in ('anonymous', 'standard')),
  student_id uuid references public.profiles (id) on delete set null,
  source_page varchar(120),
  lead_source varchar(40) not null default 'QUICK CALL',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING'
    check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING'
    check (email_status in ('PENDING', 'SENT', 'FAILED')),
  booked boolean not null default false,
  created_at timestamptz not null default now(),
  check ((audience = 'anonymous') = (student_id is null))
);
create index call_leads_created_at_idx on public.call_leads (created_at desc);
create index call_leads_student_idx on public.call_leads (student_id) where student_id is not null;
create index call_leads_email_idx on public.call_leads (lower(email), created_at desc);

alter table public.call_leads enable row level security;
revoke all on public.call_leads from public, anon, authenticated;
grant select on public.call_leads to authenticated;
grant all on public.call_leads to service_role;
create policy "staff read call leads" on public.call_leads
  for select to authenticated using (private.has_staff_permission('leads.read'));

comment on table public.call_leads is
  'Quick Call requests (Set Up a Quick Call). Zoho CRM lead (Lead_Source QUICK CALL) and emails only once a slot is booked; booked = false means no slot was picked.';

-- 2. ── call_bookings ───────────────────────────────────────────────────────
create table public.call_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_id text unique not null check (length(btrim(booking_id)) between 1 and 80),
  consultation_name text check (char_length(consultation_name) <= 200),
  student_name text not null check (char_length(student_name) between 1 and 200),
  student_email text not null check (char_length(student_email) between 3 and 254),
  student_phone text check (char_length(student_phone) <= 40),
  -- The host of the call (the Super Admin for now). The student's assigned mentor is mentor_id.
  mentor_name text check (char_length(mentor_name) <= 200),
  mentor_email text not null check (char_length(mentor_email) between 3 and 254),
  start_time timestamptz not null,
  end_time timestamptz,
  duration_minutes int default 15 check (duration_minutes between 1 and 600),
  timezone text default 'Asia/Kolkata' check (char_length(timezone) <= 64),
  meeting_provider text check (char_length(meeting_provider) <= 40),
  meeting_url text check (meeting_url is null or meeting_url ~ '^https://[^[:space:]]+$'),
  host_start_url text check (host_start_url is null or host_start_url ~ '^https://[^[:space:]]+$'),
  status text not null default 'scheduled' check (status in ('scheduled', 'rescheduled', 'cancelled', 'completed', 'no_show')),
  custom_answers jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_answers) = 'object'),
  raw_payload jsonb not null default '{}'::jsonb check (jsonb_typeof(raw_payload) = 'object'),
  audience text check (audience in ('anonymous', 'standard', 'premium')),
  lead_id uuid references public.call_leads (id) on delete set null,
  student_id uuid references public.profiles (id) on delete set null,
  mentor_id uuid references public.staff_profiles (user_id) on delete set null,
  source_page text check (char_length(source_page) <= 120),
  zoho_lead_id text check (char_length(zoho_lead_id) <= 40),
  email_status text not null default 'PENDING' check (email_status in ('PENDING', 'SENT', 'FAILED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time is null or end_time >= start_time)
);
create index call_bookings_start_idx on public.call_bookings (start_time desc);
create index call_bookings_lead_idx on public.call_bookings (lead_id) where lead_id is not null;
create index call_bookings_student_idx on public.call_bookings (student_id) where student_id is not null;
create index call_bookings_mentor_idx on public.call_bookings (mentor_id) where mentor_id is not null;

create or replace function private.call_bookings_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.call_bookings_touch() from public, anon, authenticated;
create trigger call_bookings_touch before update on public.call_bookings
  for each row execute function private.call_bookings_touch();

alter table public.call_bookings enable row level security;
revoke all on public.call_bookings from public, anon, authenticated;
-- Signed-in users read every column but the host's start link and Zoho's payload: those stay on the server
-- (the Super Admin's /ops/booking-calls page reads them with the service role after checking the role).
grant select (
  id, booking_id, consultation_name, student_name, student_email, student_phone, mentor_name, mentor_email,
  start_time, end_time, duration_minutes, timezone, meeting_provider, meeting_url, status, custom_answers,
  audience, lead_id, student_id, mentor_id, source_page, zoho_lead_id, email_status, created_at, updated_at
) on public.call_bookings to authenticated;
grant all on public.call_bookings to service_role;
create policy "super admins read call bookings" on public.call_bookings
  for select to authenticated using (private.lms_is_super_admin());
create policy "students read own call bookings" on public.call_bookings
  for select to authenticated using (student_id = (select auth.uid()));

comment on table public.call_bookings is
  'Booked quick calls from the Zoho Bookings webhook (/api/webhooks/zoho-bookings). Server writes only. Super Admin: /ops/booking-calls.';
comment on column public.call_bookings.mentor_email is 'The host''s email: the Super Admin for now.';
comment on column public.call_bookings.mentor_id is 'The student''s assigned mentor (mentor_assignments, active) when the call was booked; saved for later.';
comment on column public.call_bookings.host_start_url is 'Starts the meeting as host. Super Admin only (not granted to authenticated).';

-- 3. ── quick call words ────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['popup_content_not_loggedin', 'popup_content_loggedin', 'popup_content_premium'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_popup_check');
    execute format('alter table public.%I add constraint %I check (popup in (
      ''join-team'', ''loan-check'', ''apply-pgs'', ''scholarship'', ''medical-finance'', ''financial-blueprint'',
      ''partnership'', ''rotation-enquiry'', ''rotation-documents'', ''quick-call''))', t, t || '_popup_check');
    execute format('alter table public.%I
      add column form_line varchar(60),
      add column ready_chip varchar(24),
      add column ready_title varchar(30),
      add column ready_text varchar(140),
      add column ready_cta varchar(24),
      add column ready_later varchar(70),
      add column premium_chip varchar(24),
      add column premium_title varchar(30),
      add column premium_text varchar(140),
      add column premium_cta varchar(24),
      add column slots_line varchar(60),
      add column booked_chip varchar(24),
      add column booked_title varchar(30),
      add column booked_text varchar(140),
      add column booked_small varchar(80),
      add column show_form_line boolean not null default false,
      add column show_ready_chip boolean not null default false,
      add column show_ready_text boolean not null default false,
      add column show_ready_later boolean not null default false,
      add column show_premium_chip boolean not null default false,
      add column show_premium_text boolean not null default false,
      add column show_slots_line boolean not null default false,
      add column show_booked_chip boolean not null default false,
      add column show_booked_text boolean not null default false,
      add column show_booked_small boolean not null default false', t);
    -- Titles and buttons are always shown; a shown part has its words.
    execute format('alter table public.%I add constraint %I check (popup <> ''quick-call'' or (
      coalesce(ready_title, '''') <> '''' and coalesce(ready_cta, '''') <> ''''
      and coalesce(premium_title, '''') <> '''' and coalesce(premium_cta, '''') <> ''''
      and coalesce(booked_title, '''') <> ''''
      and (not show_form_line or coalesce(form_line, '''') <> '''')
      and (not show_ready_chip or coalesce(ready_chip, '''') <> '''')
      and (not show_ready_text or coalesce(ready_text, '''') <> '''')
      and (not show_ready_later or coalesce(ready_later, '''') <> '''')
      and (not show_premium_chip or coalesce(premium_chip, '''') <> '''')
      and (not show_premium_text or coalesce(premium_text, '''') <> '''')
      and (not show_slots_line or coalesce(slots_line, '''') <> '''')
      and (not show_booked_chip or coalesce(booked_chip, '''') <> '''')
      and (not show_booked_text or coalesce(booked_text, '''') <> '''')
      and (not show_booked_small or coalesce(booked_small, '''') <> '''')
    ))', t, t || '_quick_call_words');
    execute format($sql$insert into public.%I (
      popup, title, tag, tagline, note, cta, form_line,
      ready_chip, ready_title, ready_text, ready_cta, ready_later,
      premium_chip, premium_title, premium_text, premium_cta,
      slots_line, booked_chip, booked_title, booked_text, booked_small,
      show_title, show_tag, show_tagline, show_note, show_form_line,
      show_ready_chip, show_ready_text, show_ready_later, show_premium_chip, show_premium_text,
      show_slots_line, show_booked_chip, show_booked_text, show_booked_small
    ) values (
      'quick-call', '#PGS', %L, %L, %L, 'send & pick a time', 'Your details go to the PGS team',
      %L, 'You’re ready to book', %L, 'book a call', %L,
      'Premium', 'You’re already in Premium', 'For any doubts, please contact your admin.', 'ok, got it',
      'Slots not available? Contact admin', '✓ Call booked', 'You’re booked!', %L, 'Need to change it? Use the link in your email.',
      true, true, true, true, true,
      true, true, true, true, true,
      true, true, true, true
    )$sql$, t,
      case when t = 'popup_content_premium' then '#purplepremium' else 'quick call' end,
      case when t = 'popup_content_premium' then 'You already have Premium support.' else 'Got questions? Clear them in one 15-minute call with the PGS team.' end,
      case when t = 'popup_content_premium' then E'we’ve got\nyour\nback' else E'pick a\ntime that\nsuits you' end,
      case when t = 'popup_content_not_loggedin' then '✓ Details saved' else 'Logged in' end,
      case when t = 'popup_content_not_loggedin' then 'Pick a time that suits you. You’ll talk with the PGS team on a 15-minute call.' else 'You’ll talk with the PGS team on a 15-minute call.' end,
      case when t = 'popup_content_not_loggedin' then 'Or choose a time later: close this and press the button again.' else 'Details from your profile. Change them in Settings.' end,
      case when t = 'popup_content_not_loggedin' then 'We’ve emailed you the join link. The PGS team has your details too.' else 'Your join link is in your email.' end
    );
  end loop;
end;
$$;

-- "Book a free 15min clarity call" in the other popups now opens the Quick Call popup (/quick-call).
update public.popup_content_not_loggedin set call_url = '/quick-call' where call_url = '/contact';
update public.popup_content_loggedin set call_url = '/quick-call' where call_url = '/contact';
update public.popup_content_premium set call_url = '/quick-call' where call_url = '/contact';
