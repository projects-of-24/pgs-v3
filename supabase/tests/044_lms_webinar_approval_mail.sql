begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

-- A: teacher · M: admin (Webinars menu) · T: teacher who also has the admin menu
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0440000-0000-4000-8000-00000000000a','authenticated','authenticated','sub-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0440000-0000-4000-8000-00000000000c','authenticated','authenticated','sub-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0440000-0000-4000-8000-00000000000d','authenticated','authenticated','sub-t@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0440000-0000-4000-8000-00000000000e','authenticated','authenticated','sub-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0440000-0000-4000-8000-00000000000a','mentor','Sub teacher','active'),
  ('d0440000-0000-4000-8000-00000000000c','mentor','Sub admin','active'),
  ('d0440000-0000-4000-8000-00000000000d','mentor','Teaching admin','active'),
  ('d0440000-0000-4000-8000-00000000000e','super_admin','Super admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0440000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0440000-0000-4000-8000-00000000000a','lms-teach-webinars'),
  ('d0440000-0000-4000-8000-00000000000c','lms-admin-webinars'),
  ('d0440000-0000-4000-8000-00000000000d','lms-teach-webinars'),
  ('d0440000-0000-4000-8000-00000000000d','lms-admin-webinars');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0440000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('w', public.lms_teach_webinar_save(null, 'Needs approval', null, now() + interval '2 days', 60, 20, null));
insert into ids values ('now', public.lms_teach_webinar_save(null, 'Instant ask', null, null, 30, 20, null));
set local request.jwt.claims = '{"sub":"d0440000-0000-4000-8000-00000000000d","role":"authenticated"}';
insert into ids values ('own', public.lms_teach_webinar_save(null, 'Admin teaches', null, now() + interval '2 days', 60, 20, null));
reset role;

select is((select status from private.integration_outbox where deduplication_key = 'lms_webinar.mail_submitted:' || (select v from ids where k = 'w')),
  'pending', 'sending for approval queues the admin email');
select ok((select run_after <= now() from private.integration_outbox where deduplication_key = 'lms_webinar.mail_submitted:' || (select v from ids where k = 'w')),
  'it goes at once');
select is((select jsonb_agg(e ->> 'email' order by e ->> 'email') from jsonb_array_elements(private.lms_webinar_mail_recipients((select v from ids where k = 'w'), 'mail_submitted', '{}')) e
           where e ->> 'email' like 'sub-%@example.test'),
  '["sub-m@example.test", "sub-s@example.test", "sub-t@example.test"]'::jsonb, 'it goes to the admins (Webinars menu or Super Admin), not the teacher');
select is((select jsonb_agg(e ->> 'email' order by e ->> 'email') from jsonb_array_elements(private.lms_webinar_mail_recipients((select v from ids where k = 'own'), 'mail_submitted', '{}')) e
           where e ->> 'email' like 'sub-%@example.test'),
  '["sub-m@example.test", "sub-s@example.test"]'::jsonb, 'an admin who sent their own is not asked to approve it');
select is((select count(*)::integer from private.integration_outbox where deduplication_key = 'lms_webinar.mail_submitted:' || (select v from ids where k = 'now')),
  1, 'instant webinars are announced too');

-- Changing it while it waits does not email again.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0440000-0000-4000-8000-00000000000a","role":"authenticated"}';
select public.lms_teach_webinar_save((select v from ids where k = 'w'), 'Needs approval, changed', null, now() + interval '3 days', 60, 20, null);
reset role;
select is((select count(*)::integer from private.integration_outbox where entity_id = (select v from ids where k = 'w')::text and event_type = 'lms_webinar.mail_submitted'),
  1, 'one email per webinar, however often it is changed');

-- The worker is told it starts when approved.
update private.integration_outbox set status = 'disabled' where event_type like 'lms_webinar.%' and entity_id <> (select v from ids where k = 'now')::text and status = 'pending';
set local role service_role;
select is((public.lms_webinar_handoff_claim((select v from ids where k = 'now'), 10) -> 0 -> 'webinar' ->> 'starts_on_approval')::boolean, true, 'the claim says it starts when approved');
reset role;

-- A Super Admin without the menu ticked still gets it; an ended one does not.
update public.staff_profiles set status = 'ended' where user_id = 'd0440000-0000-4000-8000-00000000000e';
select ok(not exists (select 1 from jsonb_array_elements(private.lms_webinar_mail_recipients((select v from ids where k = 'w'), 'mail_submitted', '{}')) e
          where e ->> 'email' = 'sub-s@example.test'), 'an ended Super Admin gets nothing');

select * from finish();
rollback;
