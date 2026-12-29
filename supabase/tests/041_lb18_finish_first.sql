-- B7 Loopboard: "finish X first". Students can't move a waiting card out of its column; staff can.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','c2100000-0000-4000-8000-000000000001','authenticated','authenticated','lb18-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','c2110000-0000-4000-8000-000000000011','authenticated','authenticated','lb18-o@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','c2200000-0000-4000-8000-000000000002','authenticated','authenticated','lb18-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','c2900000-0000-4000-8000-000000000009','authenticated','authenticated','lb18-sa@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('c2200000-0000-4000-8000-000000000002','mentor','Mira Mentor'),
('c2900000-0000-4000-8000-000000000009','super_admin','Sana Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'c2900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'c2%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('c2100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months'),
('c2110000-0000-4000-8000-000000000011','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('c2200000-0000-4000-8000-000000000002','c2100000-0000-4000-8000-000000000001','c2900000-0000-4000-8000-000000000009'),
('c2200000-0000-4000-8000-000000000002','c2110000-0000-4000-8000-000000000011','c2900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('c2100000-0000-4000-8000-000000000001','c2900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('c2110000-0000-4000-8000-000000000011','c2900000-0000-4000-8000-000000000009');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,status,created_by,updated_by)
select v.id::uuid, v.sid::uuid, c.id, v.title, v.so, v.st, 'c2200000-0000-4000-8000-000000000002','c2200000-0000-4000-8000-000000000002'
from (values
  ('c2600000-0000-4000-8000-00000000000a','c2100000-0000-4000-8000-000000000001','A shortlist',1000,'live'),
  ('c2600000-0000-4000-8000-00000000000b','c2100000-0000-4000-8000-000000000001','B applications',2000,'live'),
  ('c2600000-0000-4000-8000-00000000000c','c2100000-0000-4000-8000-000000000001','C interview',3000,'live'),
  ('c2600000-0000-4000-8000-00000000000d','c2100000-0000-4000-8000-000000000001','D draft',4000,'draft'),
  ('c2600000-0000-4000-8000-00000000000e','c2110000-0000-4000-8000-000000000011','Other student card',1000,'live')) v(id,sid,title,so,st)
join public.student_board_columns c on c.student_id = v.sid::uuid and c.key = 'journey_map';
create temporary table col as select student_id, key, id from public.student_board_columns where student_id::text like 'c21%';
grant select on col to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"c2200000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000b','c2600000-0000-4000-8000-00000000000a')$$, 'mentor: B waits on A');
select lives_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000c','c2600000-0000-4000-8000-00000000000b')$$, 'mentor: C waits on B');
select throws_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000a','c2600000-0000-4000-8000-00000000000c')$$, 'P0001', 'loopboard_prerequisite_loop', 'A waiting on C would be a loop');
select throws_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000a','c2600000-0000-4000-8000-00000000000a')$$, 'P0001', 'loopboard_prerequisite_invalid', 'a card cannot wait on itself');
select throws_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000a','c2600000-0000-4000-8000-00000000000d')$$, 'P0001', 'loopboard_prerequisite_invalid', 'cannot wait on a draft');
select throws_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000a','c2600000-0000-4000-8000-00000000000e')$$, 'P0001', 'loopboard_prerequisite_invalid', 'cannot wait on another student''s card');
select throws_ok($$update public.student_tasks set prerequisite_task_id = 'c2600000-0000-4000-8000-00000000000c' where id = 'c2600000-0000-4000-8000-00000000000a'$$, 'P0001', 'loopboard_prerequisite_loop', 'a direct update is checked too');

-- student
set local request.jwt.claims = '{"sub":"c2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select public.loopboard_move_task('c2600000-0000-4000-8000-00000000000b',(select id from col where student_id='c2100000-0000-4000-8000-000000000001' and key='in_progress'),null)$$, 'P0001', 'loopboard_prerequisite_open', 'student cannot move B while A is not completed');
select lives_ok($$select public.loopboard_move_task('c2600000-0000-4000-8000-00000000000b',(select id from col where student_id='c2100000-0000-4000-8000-000000000001' and key='journey_map'),0)$$, 'student can still reorder B inside its column');
select throws_ok($$select public.loopboard_set_prerequisite('c2600000-0000-4000-8000-00000000000b',null)$$, 'P0001', 'loopboard_not_found', 'student cannot clear the lock');
select lives_ok($$select public.loopboard_move_task('c2600000-0000-4000-8000-00000000000a',(select id from col where student_id='c2100000-0000-4000-8000-000000000001' and key='in_progress'),null)$$, 'student moves A (nothing to wait on)');

-- mentor moves (staff are never locked) and completes A
set local request.jwt.claims = '{"sub":"c2200000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$select public.loopboard_move_task('c2600000-0000-4000-8000-00000000000c',(select id from col where student_id='c2100000-0000-4000-8000-000000000001' and key='in_progress'),null)$$, 'mentor can move a waiting card');
select lives_ok($$select public.loopboard_move_task('c2600000-0000-4000-8000-00000000000a',(select id from col where student_id='c2100000-0000-4000-8000-000000000001' and key='completed'),null)$$, 'mentor completes A');

set local request.jwt.claims = '{"sub":"c2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$select public.loopboard_move_task('c2600000-0000-4000-8000-00000000000b',(select id from col where student_id='c2100000-0000-4000-8000-000000000001' and key='in_progress'),null)$$, 'once A is completed the student moves B');

reset role;
select ok(exists (select 1 from public.audit_events where event_type = 'loopboard.card.prerequisite' and target_id = 'c2600000-0000-4000-8000-00000000000b'), 'setting a lock is audited');
delete from public.student_tasks where id = 'c2600000-0000-4000-8000-00000000000b';
select is((select prerequisite_task_id from public.student_tasks where id = 'c2600000-0000-4000-8000-00000000000c'), null, 'deleting the card it waits on clears the lock');
select * from finish();
rollback;
