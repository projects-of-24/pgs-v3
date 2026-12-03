begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

-- a: teacher, b: super admin, c: support person (Support desk menu), d: admin with Teachers/Students menus only
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0400000-0000-4000-8000-00000000000a','authenticated','authenticated','lmsppl-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0400000-0000-4000-8000-00000000000b','authenticated','authenticated','lmsppl-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0400000-0000-4000-8000-00000000000c','authenticated','authenticated','lmsppl-c@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0400000-0000-4000-8000-00000000000d','authenticated','authenticated','lmsppl-d@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0400000-0000-4000-8000-000000000051','authenticated','authenticated','lmsppl-s1@example.test','',now(),'{}','{"full_name":"Zed Lmspplstudent"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0400000-0000-4000-8000-00000000000a','mentor','Lmsppl Teacher','active'),
  ('d0400000-0000-4000-8000-00000000000b','super_admin','Lmsppl Boss','active'),
  ('d0400000-0000-4000-8000-00000000000c','mentor','Lmsppl Helper','active'),
  ('d0400000-0000-4000-8000-00000000000d','mentor','Lmsppl Viewer','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role where sp.user_id::text like 'd0400000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0400000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0400000-0000-4000-8000-00000000000a','lms-teach-help'),
  ('d0400000-0000-4000-8000-00000000000c','lms-admin-support'),
  ('d0400000-0000-4000-8000-00000000000d','lms-admin-creators'),
  ('d0400000-0000-4000-8000-00000000000d','lms-admin-learners');
insert into public.profiles(id, full_name) values ('d0400000-0000-4000-8000-000000000051', 'Zed Lmspplstudent') on conflict (id) do nothing;
update public.profiles set pgs_code = coalesce(pgs_code, 'PGSLMSPPL1') where id = 'd0400000-0000-4000-8000-000000000051';

set local role authenticated;

-- The viewer sees the teacher and the student, but cannot change anything.
set local request.jwt.claims = '{"sub":"d0400000-0000-4000-8000-00000000000d","role":"authenticated"}';
select is((public.lms_admin_teacher_page('Lmsppl Teacher', 1) -> 'rows' -> 0 ->> 'name'), 'Lmsppl Teacher', 'teacher is listed');
select is((public.lms_admin_teacher_page('Lmsppl Teacher', 1) ->> 'can_edit')::boolean, false, 'only Super Admin can edit');
select is((public.lms_admin_student_page('Lmspplstudent', 1) ->> 'total')::int, 1, 'student is listed');
select ok(public.lms_admin_teacher_page(null, 1) -> 'support' @> '[{"name":"Lmsppl Helper"}]', 'support list has Support desk staff');
select throws_ok($$select public.lms_admin_person_set_lock('d0400000-0000-4000-8000-00000000000a', 'teacher', 'creation', true)$$, '42501', null, 'viewer cannot lock');

-- Super Admin picks support and locks course creation.
set local request.jwt.claims = '{"sub":"d0400000-0000-4000-8000-00000000000b","role":"authenticated"}';
select lives_ok($$select public.lms_admin_person_set_support('d0400000-0000-4000-8000-00000000000a', 'teacher', 'd0400000-0000-4000-8000-00000000000c')$$, 'Super Admin sets support');
select throws_ok($$select public.lms_admin_person_set_support('d0400000-0000-4000-8000-00000000000a', 'teacher', 'd0400000-0000-4000-8000-00000000000d')$$, 'P0001', null, 'support must be on the list');
select throws_ok($$select public.lms_admin_person_set_lock('d0400000-0000-4000-8000-000000000051', 'teacher', 'access', true)$$, 'P0002', null, 'a student is not a teacher');
select lives_ok($$select public.lms_admin_person_set_lock('d0400000-0000-4000-8000-000000000051', 'student', 'posting', true)$$, 'student posting lock is stored');
select lives_ok($$select public.lms_admin_person_set_lock('d0400000-0000-4000-8000-00000000000a', 'teacher', 'creation', true)$$, 'Super Admin locks creation');

-- The teacher: new course refused; a new ticket goes to the support person.
set local request.jwt.claims = '{"sub":"d0400000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_ok($$select public.lms_teach_course_create('Locked course', null, null)$$, 'P0001', 'Course creation is locked for you. Contact the LMS team.', 'creation lock refuses a new course');
select public.lms_teach_ticket_create('Need a hand', 'Please help me with the builder.', null, 'normal');
reset role;
select is((select assigned_to from public.lms_support_tickets where creator_id = 'd0400000-0000-4000-8000-00000000000a'), 'd0400000-0000-4000-8000-00000000000c'::uuid, 'ticket goes to the support person');
update public.lms_people set lock_access = true where user_id = 'd0400000-0000-4000-8000-00000000000a';
set local role authenticated;
select ok(not ('lms-teach-courses' = any(public.lms_my_menus())), 'LMS access lock takes away Creator menus');
select throws_ok($$select public.lms_teach_ticket_list()$$, '42501', null, 'and the database refuses them');

select * from finish();
rollback;
