-- B1 Loopboard: card checklist. Staff manage items; students only tick; other students see nothing.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','b8100000-0000-4000-8000-000000000001','authenticated','authenticated','lb8-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b8110000-0000-4000-8000-000000000011','authenticated','authenticated','lb8-other@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b8200000-0000-4000-8000-000000000002','authenticated','authenticated','lb8-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b8500000-0000-4000-8000-000000000005','authenticated','authenticated','lb8-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('b8200000-0000-4000-8000-000000000002','mentor','LB8 Mentor'),
('b8500000-0000-4000-8000-000000000005','admin','LB8 Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'b8500000-0000-4000-8000-000000000005'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role
where sp.user_id::text like 'b8%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('b8100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months'),
('b8110000-0000-4000-8000-000000000011','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('b8200000-0000-4000-8000-000000000002','b8100000-0000-4000-8000-000000000001','b8500000-0000-4000-8000-000000000005');
select private.ensure_default_board_columns('b8100000-0000-4000-8000-000000000001','b8500000-0000-4000-8000-000000000005');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,created_by,updated_by)
select 'b8600000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001',c.id,'Book IELTS',1000,
  'b8500000-0000-4000-8000-000000000005','b8500000-0000-4000-8000-000000000005'
from public.student_board_columns c where c.student_id='b8100000-0000-4000-8000-000000000001' and c.key='in_progress';

create temporary table lb8_v(name text primary key, v text);
grant select, insert on lb8_v to authenticated;

set local role authenticated;
-- 1 assigned mentor adds items; student_id is taken from the card even if the caller lies
set local request.jwt.claims = '{"sub":"b8200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into lb8_v select 'before', public.loopboard_board_version('b8100000-0000-4000-8000-000000000001');
insert into public.student_task_checklist_items(id,task_id,student_id,body,sort_order) values
('b8700000-0000-4000-8000-000000000001','b8600000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','Pick test centre',1),
('b8700000-0000-4000-8000-000000000002','b8600000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','  Pay fee  ',2);
select results_eq($$select count(*)::bigint from public.student_task_checklist_items where task_id='b8600000-0000-4000-8000-000000000001'$$,
  array[2::bigint], 'assigned mentor adds checklist items');
select is((select body from public.student_task_checklist_items where id='b8700000-0000-4000-8000-000000000002'), 'Pay fee', 'item text is trimmed');
-- 2 board version changes when an item is added
select isnt((select v from lb8_v where name='before'), public.loopboard_board_version('b8100000-0000-4000-8000-000000000001'), 'board version changes when items are added');

-- 3-6 student reads and ticks, but cannot add, rename or delete
set local request.jwt.claims = '{"sub":"b8100000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$select count(*)::bigint from public.student_task_checklist_items$$, array[2::bigint], 'student reads their own checklist');
select lives_ok($$select public.loopboard_toggle_check('b8700000-0000-4000-8000-000000000001', true)$$, 'student ticks an item');
select results_eq($$select done, done_by::text from public.student_task_checklist_items where id='b8700000-0000-4000-8000-000000000001'$$,
  $$values (true, 'b8100000-0000-4000-8000-000000000001')$$, 'tick records who and is saved');
select throws_ok($$insert into public.student_task_checklist_items(task_id,student_id,body) values ('b8600000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','My own item')$$,
  '42501', null, 'student cannot add an item');
update public.student_task_checklist_items set body='Renamed' where id='b8700000-0000-4000-8000-000000000002';
delete from public.student_task_checklist_items where id='b8700000-0000-4000-8000-000000000002';
reset role;
select is((select body from public.student_task_checklist_items where id='b8700000-0000-4000-8000-000000000002'), 'Pay fee', 'student cannot rename or delete an item');

-- 9-10 another student: sees nothing, toggle answers not found
set local role authenticated;
set local request.jwt.claims = '{"sub":"b8110000-0000-4000-8000-000000000011","role":"authenticated"}';
select results_eq($$select count(*)::bigint from public.student_task_checklist_items$$, array[0::bigint], 'another student sees no items');
select throws_ok($$select public.loopboard_toggle_check('b8700000-0000-4000-8000-000000000002', true)$$,
  'P0001', 'loopboard_not_found', 'another student cannot tick (same not-found answer)');

-- 11-12 mentor removes an item; 31st item is refused
set local request.jwt.claims = '{"sub":"b8200000-0000-4000-8000-000000000002","role":"authenticated"}';
delete from public.student_task_checklist_items where id='b8700000-0000-4000-8000-000000000002';
select results_eq($$select count(*)::bigint from public.student_task_checklist_items where task_id='b8600000-0000-4000-8000-000000000001'$$,
  array[1::bigint], 'mentor removes an item');
insert into public.student_task_checklist_items(task_id,student_id,body)
select 'b8600000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','Item '||g from generate_series(1,29) g;
select throws_ok($$insert into public.student_task_checklist_items(task_id,student_id,body) values ('b8600000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','One too many')$$,
  'P0001', 'loopboard_checklist_full', 'a card holds at most 30 items');
reset role;

select * from finish();
rollback;
