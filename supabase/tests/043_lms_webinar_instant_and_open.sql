begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

-- A: teacher · B: another teacher · M: admin (Webinars menu)
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0430000-0000-4000-8000-00000000000a','authenticated','authenticated','open-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0430000-0000-4000-8000-00000000000b','authenticated','authenticated','open-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0430000-0000-4000-8000-00000000000c','authenticated','authenticated','open-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0430000-0000-4000-8000-00000000000a','mentor','Open teacher','active'),
  ('d0430000-0000-4000-8000-00000000000b','mentor','Other teacher','active'),
  ('d0430000-0000-4000-8000-00000000000c','mentor','Open admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0430000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0430000-0000-4000-8000-00000000000a','lms-teach-webinars'),
  ('d0430000-0000-4000-8000-00000000000b','lms-teach-webinars'),
  ('d0430000-0000-4000-8000-00000000000c','lms-admin-webinars');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
create temp table jobs (k text primary key, v bigint) on commit drop;
grant all on jobs to service_role;

-- The teacher asks for an instant webinar (no time) and a timed one.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0430000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('now', public.lms_teach_webinar_save(null, 'Instant one', null, null, 30, 20, null));
insert into ids values ('later', public.lms_teach_webinar_save(null, 'Timed one', null, now() + interval '2 days', 60, 20, null));
select throws_ok($$select public.lms_teach_webinar_save(null, 'Too soon', null, now() + interval '5 minutes', 60, 20, null)$$,
  'P0001', 'Pick a time at least 30 minutes from now.', 'a timed webinar still needs 30 minutes');
select throws_ok(format('select public.lms_webinar_open_link(%L, %L)', (select v from ids where k = 'now'), 'teach'),
  'P0001', 'Only an approved webinar can be opened.', 'nothing to open while it waits');

reset role;
select is((select starts_on_approval from public.lms_webinars where id = (select v from ids where k = 'now')), true, 'saved as instant');

-- The admin approves it: it starts in two minutes and the Zoho create is queued.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0430000-0000-4000-8000-00000000000c","role":"authenticated"}';
select public.lms_admin_webinar_decide((select v from ids where k = 'now'), true, null);
select public.lms_admin_webinar_decide((select v from ids where k = 'later'), true, null);

reset role;
select is((select scheduled_at from public.lms_webinars where id = (select v from ids where k = 'now')),
  date_trunc('minute', now()) + interval '2 minutes', 'approving an instant webinar starts it now');
select is((select status from private.integration_outbox where deduplication_key = 'lms_webinar.create:' || (select v from ids where k = 'now')),
  'pending', 'and queues the Zoho create');
select is((private.lms_webinar_json((select v from ids where k = 'now')) ->> 'can_open')::boolean, false, 'no Open button before Zoho answers');

-- Zoho answers for both.
insert into jobs select k, (select id from private.integration_outbox where deduplication_key = 'lms_webinar.create:' || v) from ids;
-- As if the worker claimed them.
update private.integration_outbox set status = 'processing', attempts = 1, locked_until = now() + interval '2 minutes'
where id in (select v from jobs);
set local role service_role;
select public.lms_webinar_handoff_done((select v from jobs where k = 'now'), 'sent', null,
  '{"provider":"zoho_meeting","key":"501","join_link":"https://meet.zoho.in/join-501","start_link":"https://meeting.zoho.in/start-501","embed_url":"https://embed"}');
select public.lms_webinar_handoff_done((select v from jobs where k = 'later'), 'sent', null,
  '{"provider":"zoho_meeting","key":"502","join_link":"https://meet.zoho.in/join-502","start_link":"https://meeting.zoho.in/start-502","embed_url":"https://embed"}');
reset role;
select is((private.lms_webinar_json((select v from ids where k = 'later')) ->> 'can_open')::boolean, true, 'Open shows right after approval, days before the start');
select ok(not (private.lms_webinar_json((select v from ids where k = 'later')) ? 'host_url'), 'the links still never reach the page');

-- The teacher gets the start link (host); an admin gets the join link; nobody else gets either.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0430000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is(public.lms_webinar_open_link((select v from ids where k = 'later'), 'teach'), 'https://meeting.zoho.in/start-502', 'the teacher hosts with the start link, any time before it ends');
select throws_ok(format('select public.lms_webinar_open_link(%L, %L)', (select v from ids where k = 'later'), 'admin'),
  '42501', null, 'a teacher without the admin menu cannot use the admin side');
set local request.jwt.claims = '{"sub":"d0430000-0000-4000-8000-00000000000b","role":"authenticated"}';
select throws_ok(format('select public.lms_webinar_open_link(%L, %L)', (select v from ids where k = 'later'), 'teach'),
  'P0002', 'Webinar not found.', 'another teacher cannot start it');
set local request.jwt.claims = '{"sub":"d0430000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is(public.lms_webinar_open_link((select v from ids where k = 'later'), 'admin'), 'https://meet.zoho.in/join-502', 'an admin checks it with the join link');
select throws_ok(format('select public.lms_webinar_open_link(%L, %L)', (select v from ids where k = 'later'), 'teach'),
  '42501', null, 'an admin cannot take the host link');

-- Over: closed.
reset role;
update public.lms_webinars set scheduled_at = now() - interval '3 hours' where id = (select v from ids where k = 'now');
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0430000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_ok(format('select public.lms_webinar_open_link(%L, %L)', (select v from ids where k = 'now'), 'teach'),
  'P0001', 'This webinar is over.', 'an ended webinar cannot be opened');

select * from finish();
rollback;
