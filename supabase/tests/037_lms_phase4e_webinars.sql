begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(26);

-- A: creator (also holds the admin Webinars menu) · B: another creator · M: webinar approver · S1, S2: learners
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0370000-0000-4000-8000-00000000000a','authenticated','authenticated','lms4e-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0370000-0000-4000-8000-00000000000b','authenticated','authenticated','lms4e-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0370000-0000-4000-8000-00000000000c','authenticated','authenticated','lms4e-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0370000-0000-4000-8000-000000000051','authenticated','authenticated','lms4e-s1@example.test','',now(),'{}','{"full_name":"Asha Learner"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0370000-0000-4000-8000-000000000052','authenticated','authenticated','lms4e-s2@example.test','',now(),'{}','{"full_name":"Ravi Learner"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0370000-0000-4000-8000-00000000000a','mentor','Webinar creator','active'),
  ('d0370000-0000-4000-8000-00000000000b','mentor','Other creator','active'),
  ('d0370000-0000-4000-8000-00000000000c','mentor','Webinar approver','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0370000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0370000-0000-4000-8000-00000000000a','lms-teach-webinars'),
  ('d0370000-0000-4000-8000-00000000000a','lms-admin-webinars'),
  ('d0370000-0000-4000-8000-00000000000b','lms-teach-webinars'),
  ('d0370000-0000-4000-8000-00000000000c','lms-admin-webinars'),
  ('d0370000-0000-4000-8000-00000000000c','lms-admin-overview');
insert into public.profiles(id, full_name) values
  ('d0370000-0000-4000-8000-000000000051', 'Asha Learner'),
  ('d0370000-0000-4000-8000-000000000052', 'Ravi Learner')
  on conflict (id) do update set full_name = excluded.full_name;

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0370000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_ok($$select public.lms_teach_webinar_save(null, 'Visa Q&A', null, now() + interval '10 minutes', 60, 50, null)$$, 'P0001', null, 'at least 30 minutes from now');
select throws_ok($$select public.lms_teach_webinar_save(null, 'Visa Q&A', null, now() + interval '2 days', 10, 50, null)$$, 'P0001', null, 'at least 15 minutes long');
select throws_ok($$select public.lms_teach_webinar_save(null, 'Visa Q&A', null, now() + interval '2 days', 60, 0, null)$$, 'P0001', null, 'at least one seat');
select throws_ok($$select public.lms_teach_webinar_save(null, 'Visa Q&A', null, now() + interval '2 days', 60, 50, gen_random_uuid())$$, 'P0001', null, 'only your own course');
insert into ids values ('w1', public.lms_teach_webinar_save(null, 'Visa Q&A', 'Bring your questions.', now() + interval '2 days', 60, 2, null));
insert into ids values ('w2', public.lms_teach_webinar_save(null, 'SOP clinic', null, now() + interval '3 days', 45, 20, null));
select is(public.lms_teach_webinar_list() -> 'webinars' -> 0 ->> 'status', 'pending_approval', 'waits for approval');
select lives_ok($$select public.lms_teach_webinar_save((select v from ids where k = 'w1'), 'Visa Q&A live', 'Bring your questions.', now() + interval '2 days', 90, 2, null)$$, 'change while waiting');
select throws_ok($$select public.lms_admin_webinar_decide((select v from ids where k = 'w1'), true, null)$$, '42501', null, 'nobody approves their own webinar');

-- B sees none of A's
set local request.jwt.claims = '{"sub":"d0370000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is(jsonb_array_length(public.lms_teach_webinar_list() -> 'webinars'), 0, 'other creator: none');
select throws_ok($$select public.lms_teach_webinar_cancel((select v from ids where k = 'w1'), null)$$, 'P0002', null, 'other creator cannot cancel');
select throws_ok($$select * from public.lms_webinar_registrations((select v from ids where k = 'w1'))$$, 'P0002', null, 'other creator cannot see sign-ups');
select throws_ok($$select public.lms_admin_webinar_list('waiting')$$, '42501', null, 'no admin menu');

-- Approver
set local request.jwt.claims = '{"sub":"d0370000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((public.lms_admin_webinar_list('waiting') -> 'counts' ->> 'waiting')::int, 2, 'two waiting');
select is((public.lms_admin_overview() -> 'tiles' ->> 'webinars')::int, 2, 'overview tile counts them');
select throws_ok($$select public.lms_admin_webinar_decide((select v from ids where k = 'w2'), false, 'no')$$, 'P0001', null, 'turning down needs a reason');
select lives_ok($$select public.lms_admin_webinar_decide((select v from ids where k = 'w1'), true, null)$$, 'approve w1');
select lives_ok($$select public.lms_admin_webinar_decide((select v from ids where k = 'w2'), false, 'Please pick a weekday.')$$, 'turn down w2');
select throws_ok($$select public.lms_admin_webinar_decide((select v from ids where k = 'w1'), true, null)$$, 'P0001', null, 'cannot decide twice');
select is((public.lms_admin_webinar_list('upcoming') -> 'webinars' -> 0 ->> 'status'), 'scheduled', 'w1 upcoming');

-- Learners sign up (the learner pages come later; written as the system)
reset role;
insert into public.lms_webinar_registrations (webinar_id, creator_id, student_id)
select (select v from ids where k = 'w1'), 'd0370000-0000-4000-8000-00000000000a', s
from unnest(array['d0370000-0000-4000-8000-000000000051','d0370000-0000-4000-8000-000000000052']::uuid[]) s;
set local role authenticated;

set local request.jwt.claims = '{"sub":"d0370000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from public.lms_webinar_registrations((select v from ids where k = 'w1'))), 2, 'creator sees two sign-ups');
select is((public.lms_teach_webinar_list() -> 'webinars' -> 1 ->> 'seats_left')::int, 0, 'no seats left');
select is(public.lms_teach_webinar_list() -> 'webinars' -> 0 ->> 'decision_reason', 'Please pick a weekday.', 'creator sees why w2 was turned down');
select throws_ok($$select public.lms_teach_webinar_save((select v from ids where k = 'w1'), 'Changed', null, now() + interval '2 days', 60, 2, null)$$, 'P0001', null, 'no edits once approved');
select lives_ok($$select public.lms_teach_webinar_cancel((select v from ids where k = 'w1'), 'Unwell, sorry.')$$, 'creator cancels');
select throws_ok($$select public.lms_teach_webinar_cancel((select v from ids where k = 'w1'), null)$$, 'P0001', null, 'already cancelled');

set local request.jwt.claims = '{"sub":"d0370000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((public.lms_admin_webinar_list('cancelled') -> 'webinars' -> 0 ->> 'cancel_reason'), 'Unwell, sorry.', 'admin sees the reason');

reset role;
select ok(exists (select 1 from public.admin_audit_logs where domain = 'lms' and action = 'lms.webinar.approved'), 'audited');

select * from finish();
rollback;
