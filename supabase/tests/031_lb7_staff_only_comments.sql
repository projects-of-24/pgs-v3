-- R5 Loopboard: staff-only card comments stay with staff (read, write, notification, refresh fingerprint).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','b7100000-0000-4000-8000-000000000001','authenticated','authenticated','lb7-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b7200000-0000-4000-8000-000000000002','authenticated','authenticated','lb7-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b7500000-0000-4000-8000-000000000005','authenticated','authenticated','lb7-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('b7200000-0000-4000-8000-000000000002','mentor','LB7 Mentor'),
('b7500000-0000-4000-8000-000000000005','admin','LB7 Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'b7500000-0000-4000-8000-000000000005'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role
where sp.user_id::text like 'b7%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('b7100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('b7200000-0000-4000-8000-000000000002','b7100000-0000-4000-8000-000000000001','b7500000-0000-4000-8000-000000000005');
select private.ensure_default_board_columns('b7100000-0000-4000-8000-000000000001','b7500000-0000-4000-8000-000000000005');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,created_by,updated_by)
select 'b7600000-0000-4000-8000-000000000001','b7100000-0000-4000-8000-000000000001',c.id,'SOP writing',1000,
  'b7500000-0000-4000-8000-000000000005','b7500000-0000-4000-8000-000000000005'
from public.student_board_columns c where c.student_id='b7100000-0000-4000-8000-000000000001' and c.key='in_progress';
delete from public.notifications where student_id='b7100000-0000-4000-8000-000000000001';

create temporary table lb7_v(name text primary key, v text);
grant select, insert on lb7_v to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"b7100000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into lb7_v select 'student0', public.loopboard_board_version('b7100000-0000-4000-8000-000000000001');
set local request.jwt.claims = '{"sub":"b7200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into lb7_v select 'mentor0', public.loopboard_board_version('b7100000-0000-4000-8000-000000000001');

-- the mentor writes a staff-only note on the card
insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
('b7100000-0000-4000-8000-000000000001','b7200000-0000-4000-8000-000000000002','Chase the registrar if not in by the 12th.','staff_only','b7600000-0000-4000-8000-000000000001');

-- 1 mentor reads it
select results_eq($$select count(*)::bigint from public.workspace_comments where task_id='b7600000-0000-4000-8000-000000000001' and visibility='staff_only'$$,
  array[1::bigint], 'assigned mentor reads the staff-only note');
-- 2 mentor's fingerprint changes
select isnt((select v from lb7_v where name='mentor0'), public.loopboard_board_version('b7100000-0000-4000-8000-000000000001'),
  'mentor board version changes after a staff-only note');

set local request.jwt.claims = '{"sub":"b7100000-0000-4000-8000-000000000001","role":"authenticated"}';
-- 3 student cannot read it
select results_eq($$select count(*)::bigint from public.workspace_comments where task_id='b7600000-0000-4000-8000-000000000001'$$,
  array[0::bigint], 'student cannot read the staff-only note');
-- 4 student's fingerprint is unchanged (no refresh, no hint)
select is((select v from lb7_v where name='student0'), public.loopboard_board_version('b7100000-0000-4000-8000-000000000001'),
  'student board version unchanged by a staff-only note');
-- 5 student cannot post a staff-only comment
select throws_ok($$insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
  ('b7100000-0000-4000-8000-000000000001','b7100000-0000-4000-8000-000000000001','sneaky','staff_only','b7600000-0000-4000-8000-000000000001')$$,
  '42501', null, 'student cannot write a staff-only comment');
-- 6 a student-visible reply still works and changes the student's fingerprint
insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
('b7100000-0000-4000-8000-000000000001','b7100000-0000-4000-8000-000000000001','Registrar says next week.','student_visible','b7600000-0000-4000-8000-000000000001');
select isnt((select v from lb7_v where name='student0'), public.loopboard_board_version('b7100000-0000-4000-8000-000000000001'),
  'student board version changes after a visible comment');
reset role;

-- 7 no student notification for the staff-only note
select results_eq($$select count(*)::bigint from public.notifications where student_id='b7100000-0000-4000-8000-000000000001' and recipient_kind='student' and event_type='mentor_comment'$$,
  array[0::bigint], 'staff-only note sends the student no notification');
-- 8 a visible mentor comment still notifies the student
set local role authenticated;
set local request.jwt.claims = '{"sub":"b7200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
('b7100000-0000-4000-8000-000000000001','b7200000-0000-4000-8000-000000000002','Thanks, keep me posted.','student_visible','b7600000-0000-4000-8000-000000000001');
reset role;
select results_eq($$select count(*)::bigint from public.notifications where student_id='b7100000-0000-4000-8000-000000000001' and recipient_kind='student' and event_type='mentor_comment'$$,
  array[1::bigint], 'visible mentor comment still notifies the student');

select * from finish();
rollback;
