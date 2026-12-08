begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

-- A: teacher · M: admin (Webinars menu) · S1, S2: learners
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0420000-0000-4000-8000-00000000000a','authenticated','authenticated','mail-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0420000-0000-4000-8000-00000000000c','authenticated','authenticated','mail-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0420000-0000-4000-8000-000000000051','authenticated','authenticated','mail-s1@example.test','',now(),'{}','{"full_name":"Asha Learner"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0420000-0000-4000-8000-000000000052','authenticated','authenticated','mail-s2@example.test','',now(),'{}','{"full_name":"Ravi Learner"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0420000-0000-4000-8000-00000000000a','mentor','Mail teacher','active'),
  ('d0420000-0000-4000-8000-00000000000c','mentor','Mail admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0420000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0420000-0000-4000-8000-00000000000a','lms-teach-webinars'),
  ('d0420000-0000-4000-8000-00000000000c','lms-admin-webinars');
insert into public.profiles(id, full_name) values
  ('d0420000-0000-4000-8000-000000000051', 'Asha Learner'),
  ('d0420000-0000-4000-8000-000000000052', 'Ravi Learner')
  on conflict (id) do update set full_name = excluded.full_name;
insert into private.lms_zoho_presenters(staff_user_id, zoho_zuid) values ('d0420000-0000-4000-8000-00000000000a', '777000777');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
create temp table claimed (k text primary key, v jsonb) on commit drop;
grant all on claimed to service_role;

create function pg_temp.job(p_kind text) returns private.integration_outbox language sql as $$
  select * from private.integration_outbox
  where entity_id = (select v from ids where k = 'w1')::text and event_type = 'lms_webinar.' || p_kind
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0420000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('w1', public.lms_teach_webinar_save(null, 'Mail one', null, date_trunc('minute', now()) + interval '3 days', 60, 20, null));
set local request.jwt.claims = '{"sub":"d0420000-0000-4000-8000-00000000000c","role":"authenticated"}';
select public.lms_admin_webinar_decide((select v from ids where k = 'w1'), true, null);
reset role;
-- The "waiting for approval" email (20261227100000) is not what this test is about: treat it as sent.
update private.integration_outbox set status = 'sent', processed_at = now()
where event_type = 'lms_webinar.mail_submitted' and entity_id in (select v::text from ids);

-- The create job carries the teacher's Zoho user id as presenter.
reset role;
set local role service_role;
insert into claimed values ('create', public.lms_webinar_handoff_claim((select v from ids where k = 'w1'), 10));
reset role;
select is((select v -> 0 -> 'webinar' ->> 'presenter_zuid' from claimed where k = 'create'), '777000777', 'the teacher hosts: their Zoho user id is sent as presenter');
select is((select v -> 0 ->> 'action' from claimed where k = 'create'), 'create', 'the create job first');

-- Zoho answers: the meeting is stored and its emails are queued.
set local role service_role;
select public.lms_webinar_handoff_done((select (v -> 0 ->> 'job_id')::bigint from claimed where k = 'create'), 'sent', null,
  '{"provider":"zoho_meeting","key":"9988","join_link":"https://join","start_link":"https://start","embed_url":"https://embed"}');
reset role;
select is((select meeting_provider || ':' || meeting_id || ':' || embed_url from public.lms_webinars where id = (select v from ids where k = 'w1')),
  'zoho_meeting:9988:https://embed', 'provider, key and embed URL stored');
select is((pg_temp.job('mail_created')).status, 'pending', 'created email queued');
select ok((pg_temp.job('mail_created')).run_after <= now(), 'created email goes now');
select is((pg_temp.job('mail_24h')).run_after, (select scheduled_at - interval '24 hours' from public.lms_webinars where id = (select v from ids where k = 'w1')), '24 hour reminder at the right time');
select is((pg_temp.job('mail_1h')).run_after, (select scheduled_at - interval '1 hour' from public.lms_webinars where id = (select v from ids where k = 'w1')), '1 hour reminder at the right time');
select is((pg_temp.job('mail_5m')).run_after, (select scheduled_at - interval '5 minutes' from public.lms_webinars where id = (select v from ids where k = 'w1')), '5 minute reminder at the right time');

-- Created email: teacher and admin, not learners.
-- Only this test's people (a local Super Admin also gets admin emails).
select is((select jsonb_agg(e) from jsonb_array_elements(private.lms_webinar_mail_recipients((select v from ids where k = 'w1'), 'mail_created', '{}')) e
           where e ->> 'email' like 'mail-%@example.test'),
  '[{"name":"Mail admin","role":"admin","email":"mail-m@example.test"},{"name":"Mail teacher","role":"teacher","email":"mail-a@example.test"}]'::jsonb,
  'created email: admin and teacher');

-- Learners sign up: each gets a confirmation job.
insert into public.lms_webinar_registrations(webinar_id, creator_id, student_id)
values ((select v from ids where k = 'w1'), 'd0420000-0000-4000-8000-00000000000a', 'd0420000-0000-4000-8000-000000000051'),
       ((select v from ids where k = 'w1'), 'd0420000-0000-4000-8000-00000000000a', 'd0420000-0000-4000-8000-000000000052');
select is((select count(*)::integer from private.integration_outbox where entity_id = (select v from ids where k = 'w1')::text and event_type = 'lms_webinar.mail_registered'), 2, 'a confirmation per sign-up');
select is(jsonb_array_length(private.lms_webinar_mail_recipients((select v from ids where k = 'w1'), 'mail_registered',
  jsonb_build_object('registration_id', (select id from public.lms_webinar_registrations where student_id = 'd0420000-0000-4000-8000-000000000051')))), 1,
  'the confirmation goes only to that learner');
select is(jsonb_array_length(private.lms_webinar_mail_recipients((select v from ids where k = 'w1'), 'mail_1h', '{}')), 3, 'reminders: teacher and both learners');

-- Someone who already got an email is not sent it again.
insert into private.lms_webinar_mail_log(webinar_id, kind, email) values ((select v from ids where k = 'w1'), 'mail_1h', 'MAIL-S1@example.test');
select is(jsonb_array_length(private.lms_webinar_mail_recipients((select v from ids where k = 'w1'), 'mail_1h', '{}')), 2, 'already sent (any case) is skipped');

-- A partly failed email job records who got it, and retries.
update private.integration_outbox set status = 'processing', attempts = 1, locked_until = now() + interval '1 minute'
where id = (pg_temp.job('mail_24h')).id;
insert into claimed values ('mail_24h', to_jsonb((pg_temp.job('mail_24h')).id));
set local role service_role;
select public.lms_webinar_handoff_done((select v::text::bigint from claimed where k = 'mail_24h'),
  'retry', '1 of 3 not sent', null, array['mail-a@example.test', 'mail-s2@example.test']);
reset role;
select is((pg_temp.job('mail_24h')).status, 'pending', 'partly failed email retries');
select is(jsonb_array_length(private.lms_webinar_mail_recipients((select v from ids where k = 'w1'), 'mail_24h', '{}')), 1, 'the retry goes only to who did not get it');

-- Cancelled: reminders stop, everyone is told.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0420000-0000-4000-8000-00000000000a","role":"authenticated"}';
select public.lms_teach_webinar_cancel((select v from ids where k = 'w1'), 'Teacher is ill');
reset role;
select is((pg_temp.job('mail_5m')).status, 'disabled', 'reminders stop when it is cancelled');
select is((pg_temp.job('mail_cancelled')).status, 'pending', 'the cancellation email is queued');
select is((select count(*)::integer from jsonb_array_elements(private.lms_webinar_mail_recipients((select v from ids where k = 'w1'), 'mail_cancelled', '{}')) e
           where e ->> 'email' like 'mail-%@example.test'), 4, 'cancellation: teacher, admin and both learners');

select * from finish();
rollback;
