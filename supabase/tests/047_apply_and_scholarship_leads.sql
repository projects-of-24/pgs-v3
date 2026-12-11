begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(22);

-- S: super admin · A: admin (leads.read) · U: student
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0470000-0000-4000-8000-00000000000a','authenticated','authenticated','apply-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0470000-0000-4000-8000-00000000000b','authenticated','authenticated','apply-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0470000-0000-4000-8000-00000000000c','authenticated','authenticated','apply-u@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0470000-0000-4000-8000-00000000000a','super_admin','Apply super admin','active'),
  ('d0470000-0000-4000-8000-00000000000b','admin','Apply admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0470000-%';

-- ── leads ──────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.apply_pgs_leads', 'SELECT,INSERT'), 'visitors cannot touch apply leads');
select ok(not has_table_privilege('anon', 'public.scholarship_leads', 'SELECT,INSERT'), 'visitors cannot touch scholarship leads');
select ok(not has_table_privilege('authenticated', 'public.apply_pgs_leads', 'INSERT,UPDATE,DELETE'), 'signed-in users cannot write apply leads');
select ok(not has_table_privilege('authenticated', 'public.scholarship_leads', 'INSERT,UPDATE,DELETE'), 'signed-in users cannot write scholarship leads');
set local role service_role;
select lives_ok($$insert into public.apply_pgs_leads(name,email,planning_to_study) values ('Apply Lead','apply@example.test','MS/Masters Abroad')$$, 'apply lead without a phone');
select lives_ok($$insert into public.scholarship_leads(name,email,country,course_level) values ('Scholar Lead','scholar@example.test','USA','Master’s')$$, 'scholarship lead without a phone');
select throws_ok($$insert into public.apply_pgs_leads(name,email,planning_to_study) values ('Apply Lead','apply@example.test',' ')$$, '23514', null, 'a blank study plan is refused');
select throws_ok($$insert into public.scholarship_leads(name,email,country) values ('Scholar Lead','scholar@example.test','USA')$$, '23502', null, 'the course level is needed');
reset role;
select is((select lead_source || ' ' || sync_status || ' ' || email_status from public.apply_pgs_leads where email='apply@example.test'), 'APPLY PGS PENDING PENDING', 'apply defaults');
select is((select lead_source || ' ' || sync_status || ' ' || email_status from public.scholarship_leads where email='scholar@example.test'), 'SCHOLARSHIP PENDING PENDING', 'scholarship defaults');

-- ── options ────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.planning_to_study_dropdown', 'SELECT') and not has_table_privilege('anon', 'public.course_level_dropdown', 'SELECT'), 'visitors cannot read the lists directly');
select ok(has_table_privilege('service_role', 'public.planning_to_study_dropdown', 'SELECT') and has_table_privilege('service_role', 'public.course_level_dropdown', 'SELECT'), 'the server can read both lists');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0470000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.apply_pgs_leads where email='apply@example.test') + (select count(*)::int from public.scholarship_leads where email='scholar@example.test'), 2, 'admin (leads.read) can read both');
select is((select count(*)::int from public.planning_to_study_dropdown) + (select count(*)::int from public.course_level_dropdown), 0, 'other staff see no options');
select throws_ok($$insert into public.planning_to_study_dropdown(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add a study plan');
select throws_ok($$insert into public.course_level_dropdown(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add a course level');

set local request.jwt.claims = '{"sub":"d0470000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from public.apply_pgs_leads) + (select count(*)::int from public.scholarship_leads), 0, 'students see no leads');

set local request.jwt.claims = '{"sub":"d0470000-0000-4000-8000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into public.planning_to_study_dropdown(label) values ('  Test   Plan ')$$, 'super admin adds a study plan');
select is((select label from public.planning_to_study_dropdown order by position desc limit 1), 'Test Plan', 'spaces are tidied and it goes last');
select throws_ok($$insert into public.planning_to_study_dropdown(label) values ('test plan')$$, '23505', null, 'the same option twice is refused');
delete from public.course_level_dropdown where position > (select min(position) from public.course_level_dropdown);
select throws_ok($$delete from public.course_level_dropdown$$, 'P0001', 'Keep at least one option in the popup.', 'the last course level stays');
select lives_ok($$update public.course_level_dropdown set label = 'Masters'$$, 'super admin renames a course level');
reset role;

select * from finish();
rollback;
