begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0390000-0000-4000-8000-00000000000a','authenticated','authenticated','lmspf-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0390000-0000-4000-8000-00000000000b','authenticated','authenticated','lmspf-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0390000-0000-4000-8000-00000000000a','mentor','Preview Teacher','active'),
  ('d0390000-0000-4000-8000-00000000000b','mentor','Other creator','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role where sp.user_id::text like 'd0390000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0390000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0390000-0000-4000-8000-00000000000b','lms-teach-courses');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

update public.lms_completion_rules set access_length = 'teacher', certificate_enabled = true where id = 1;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0390000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('course', public.lms_teach_course_create('Preview facts course', null, null));
reset role;
update public.lms_courses set access_type = 'fixed', access_months = 6 where id = (select v from ids where k = 'course');
set local role authenticated;

select is(public.lms_course_preview_facts((select v from ids where k = 'course')) ->> 'teacher_name', 'Preview Teacher', 'teacher name comes from the staff profile');
select is(public.lms_course_preview_facts((select v from ids where k = 'course')) ->> 'access', 'fixed', 'access "teacher" uses the course setting');
select is((public.lms_course_preview_facts((select v from ids where k = 'course')) ->> 'access_months')::int, 6, 'months come from the course');
select is((public.lms_course_preview_facts((select v from ids where k = 'course')) ->> 'certificate')::boolean, true, 'certificate follows the rules');

reset role;
update public.lms_completion_rules set access_length = 'lifetime', certificate_enabled = false where id = 1;
set local role authenticated;
select is(public.lms_course_preview_facts((select v from ids where k = 'course')) ->> 'access', 'lifetime', 'a global access length wins over the course');

set local request.jwt.claims = '{"sub":"d0390000-0000-4000-8000-00000000000b","role":"authenticated"}';
select throws_ok(format('select public.lms_course_preview_facts(%L)', (select v from ids where k = 'course')), '42501', null, 'another creator cannot read it');

select * from finish();
rollback;
