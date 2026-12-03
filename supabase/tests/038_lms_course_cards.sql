begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0380000-0000-4000-8000-00000000000a','authenticated','authenticated','lmscards-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0380000-0000-4000-8000-00000000000b','authenticated','authenticated','lmscards-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0380000-0000-4000-8000-000000000051','authenticated','authenticated','lmscards-s1@example.test','',now(),'{}','{"full_name":"Card Learner"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0380000-0000-4000-8000-00000000000a','mentor','Cards creator','active'),
  ('d0380000-0000-4000-8000-00000000000b','mentor','Other creator','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role where sp.user_id::text like 'd0380000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0380000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0380000-0000-4000-8000-00000000000b','lms-teach-courses');
insert into public.profiles(id, full_name) values ('d0380000-0000-4000-8000-000000000051', 'Card Learner') on conflict (id) do nothing;

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0380000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('course', public.lms_teach_course_create('Cards test course', null, null));
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"price":499}'::jsonb);
select public.lms_teach_outcome_add((select v from ids where k = 'course'), 'Know the visa steps');
insert into ids select 'sec', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') order by s.display_order limit 1;
insert into ids values ('l1', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'One'));
insert into ids values ('l2', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Two'));
select public.lms_teach_exercise_save((select v from ids where k = 'l1'), 'Write your SOP outline.');

reset role;
-- one transaction gives both courses the same now(): age the original so the copy is newest
update public.lms_courses set created_at = now() - interval '1 minute' where id = (select v from ids where k = 'course');
insert into public.lms_enrolments (student_id, course_id, course_version_id, creator_id, source)
select 'd0380000-0000-4000-8000-000000000051', c.id, c.draft_version_id, c.creator_id, 'given' from public.lms_courses c where c.id = (select v from ids where k = 'course');
set local role authenticated;

select is((select lessons from public.lms_teach_course_cards() where id = (select v from ids where k = 'course')), 2, 'card: lessons of the draft');
select is((select price from public.lms_teach_course_cards() where id = (select v from ids where k = 'course')), 499.00::numeric, 'card: price');
select is((select students from public.lms_teach_course_cards() where id = (select v from ids where k = 'course')), 1, 'card: students are active enrolments');

insert into ids values ('copy', public.lms_teach_course_duplicate((select v from ids where k = 'course')));
select is((select title from public.lms_teach_course_cards() limit 1), 'Copy of Cards test course', 'the copy is first (newest)');
select is((select status from public.lms_teach_course_cards() where id = (select v from ids where k = 'copy')), 'draft', 'the copy is a draft');
select is((select lessons from public.lms_teach_course_cards() where id = (select v from ids where k = 'copy')), 2, 'lessons copied');
select is((select students from public.lms_teach_course_cards() where id = (select v from ids where k = 'copy')), 0, 'learners are not copied');
reset role;
select is((select count(*)::int from public.lms_exercises e join public.lms_courses c on c.draft_version_id = e.course_version_id where c.id = (select v from ids where k = 'copy')), 1, 'exercise copied');
set local role authenticated;

set local request.jwt.claims = '{"sub":"d0380000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.lms_teach_course_cards()), 0, 'other creator sees none');
select throws_ok($$select public.lms_teach_course_duplicate((select v from ids where k = 'course'))$$, 'P0002', null, 'other creator cannot duplicate');

select * from finish();
rollback;
