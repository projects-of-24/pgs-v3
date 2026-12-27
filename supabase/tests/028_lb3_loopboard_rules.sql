-- LB-3 Loopboard: column rules, move RPC, task document slot, document flow, card thread.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(35);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','b3100000-0000-4000-8000-000000000001','authenticated','authenticated','lb3-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b3110000-0000-4000-8000-000000000011','authenticated','authenticated','lb3-other@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b3200000-0000-4000-8000-000000000002','authenticated','authenticated','lb3-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b3300000-0000-4000-8000-000000000003','authenticated','authenticated','lb3-unrelated@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b3500000-0000-4000-8000-000000000005','authenticated','authenticated','lb3-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('b3200000-0000-4000-8000-000000000002','mentor','LB3 Mentor'),
('b3300000-0000-4000-8000-000000000003','mentor','LB3 Unrelated'),
('b3500000-0000-4000-8000-000000000005','admin','LB3 Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'b3500000-0000-4000-8000-000000000005'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role
where sp.user_id::text like 'b3%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('b3100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months'),
('b3110000-0000-4000-8000-000000000011','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('b3200000-0000-4000-8000-000000000002','b3100000-0000-4000-8000-000000000001','b3500000-0000-4000-8000-000000000005');
select private.ensure_default_board_columns('b3100000-0000-4000-8000-000000000001','b3500000-0000-4000-8000-000000000005');
select private.ensure_default_board_columns('b3110000-0000-4000-8000-000000000011','b3500000-0000-4000-8000-000000000005');

insert into public.student_tasks(id,student_id,column_id,title,created_by,updated_by)
select v.id::uuid, v.student::uuid, c.id, v.title, 'b3500000-0000-4000-8000-000000000005','b3500000-0000-4000-8000-000000000005'
from (values
  ('b3600000-0000-4000-8000-000000000001','b3100000-0000-4000-8000-000000000001','SOP writing'),
  ('b3600000-0000-4000-8000-000000000002','b3100000-0000-4000-8000-000000000001','Shortlist universities'),
  ('b3600000-0000-4000-8000-000000000003','b3110000-0000-4000-8000-000000000011','Other student card'),
  ('b3600000-0000-4000-8000-000000000004','b3100000-0000-4000-8000-000000000001','SOP writing')
) v(id,student,title)
join public.student_board_columns c on c.student_id=v.student::uuid and c.key='journey_map';

create temporary table lb3_ids(name text primary key, id uuid);
grant select, insert on lb3_ids to authenticated;

-- 1-2 defaults
select results_eq($$select key from public.student_board_columns where student_id='b3100000-0000-4000-8000-000000000001' and student_can_drop order by sort_order$$,
  array['journey_map','in_progress','draft_phase'], 'default board: students may drop in the first three columns');
select results_eq($$select student_can_drop from public.student_board_columns where student_id='b3100000-0000-4000-8000-000000000001' and key='completed'$$,
  array[false], 'default board: Completed is mentor-only');

-- Student
set local role authenticated;
set local request.jwt.claims = '{"sub":"b3100000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where key='completed'))$$,
  'P0001','loopboard_column_locked','student cannot drop into Completed');
select lives_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where key='in_progress'))$$,
  'student moves own card into In Progress');
select results_eq($$select c.key from public.student_tasks t join public.student_board_columns c on c.id=t.column_id where t.id='b3600000-0000-4000-8000-000000000001'$$,
  array['in_progress'], 'move persisted');
select throws_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000003',gen_random_uuid())$$,
  'P0001','loopboard_not_found','student cannot move another student card (same error as missing)');
select throws_ok($$select public.loopboard_move_task(gen_random_uuid(),gen_random_uuid())$$,
  'P0001','loopboard_not_found','missing card gives the same error');
select throws_ok($$select public.loopboard_set_task_document('b3600000-0000-4000-8000-000000000001',true)$$,
  'P0001','loopboard_not_found','student cannot mark a card as needing a document');
select results_eq($$with u as (update public.student_board_columns set student_can_drop=true where key='completed' returning 1) select count(*)::bigint from u$$,
  array[0::bigint],'student cannot change a column rule');

-- Mentor
set local request.jwt.claims = '{"sub":"b3200000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where student_id='b3110000-0000-4000-8000-000000000011' limit 1))$$,
  'P0001','loopboard_not_found','mentor cannot move a card into an unassigned student board');
select lives_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000002',(select id from public.student_board_columns where student_id='b3100000-0000-4000-8000-000000000001' and key='completed'))$$,
  'mentor may drop into Completed');
insert into lb3_ids select 'slot1', public.loopboard_set_task_document('b3600000-0000-4000-8000-000000000001',true);
select results_eq($$select requirement_kind from public.student_document_requirements where id=(select id from lb3_ids where name='slot1')$$,
  array['task'], 'marking a card creates a task document slot');
select results_eq($$select public.loopboard_set_task_document('b3600000-0000-4000-8000-000000000001',true)=(select id from lb3_ids where name='slot1')$$,
  array[true], 'marking twice keeps the same slot');
select lives_ok($$select public.loopboard_set_task_document('b3600000-0000-4000-8000-000000000004',true)$$,
  'two cards with the same name get separate slots');
select results_eq($$with u as (update public.student_board_columns set student_can_drop=false where student_id='b3100000-0000-4000-8000-000000000001' and key='journey_map' returning 1) select count(*)::bigint from u$$,
  array[1::bigint],'mentor changes a column rule');

set local request.jwt.claims = '{"sub":"b3300000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.loopboard_set_task_document('b3600000-0000-4000-8000-000000000001',false)$$,
  'P0001','loopboard_not_found','unassigned mentor cannot touch the card');
select throws_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where key='completed' limit 1))$$,
  'P0001','loopboard_not_found','unassigned mentor cannot move the card');

-- Student uploads -> Draft Phase
set local request.jwt.claims = '{"sub":"b3100000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select public.loopboard_move_task('b3600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where key='journey_map'))$$,
  'P0001','loopboard_column_locked','mentor switch-off blocks students at once');
insert into lb3_ids select 'sess1', session_id from public.create_document_upload_session((select id from lb3_ids where name='slot1'),'sop-v1.pdf','application/pdf',100);
select lives_ok($$select public.finalize_student_document((select id from lb3_ids where name='sess1'),repeat('a',64),100)$$, 'student finalizes v1');
select results_eq($$select c.key from public.student_tasks t join public.student_board_columns c on c.id=t.column_id where t.id='b3600000-0000-4000-8000-000000000001'$$,
  array['draft_phase'], 'upload moves the card to Draft Phase');
select throws_ok($$select * from public.create_document_upload_session((select id from lb3_ids where name='slot1'),'sop-v1b.pdf','application/pdf',100)$$,
  'P0001','loopboard_waiting_for_review','no second upload while waiting for the mentor');

reset role; -- scanner verdict (Phase 4D: staff review only clean documents)
update public.student_documents set scan_status='clean', scanned_at=now() where requirement_id=(select id from lb3_ids where name='slot1') and scan_status='pending';
set local role authenticated;
-- Mentor rejects -> card stays, note in thread
set local request.jwt.claims = '{"sub":"b3200000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$update public.student_documents set qc_status='rejected', reviewed_by='b3200000-0000-4000-8000-000000000002', review_note='  ', reviewed_at=now() where requirement_id=(select id from lb3_ids where name='slot1')$$,
  'P0001','loopboard_reject_needs_note','rejecting a card document needs a note');
select lives_ok($$update public.student_documents set qc_status='rejected', reviewed_by='b3200000-0000-4000-8000-000000000002', review_note='Add your research paragraph', reviewed_at=now() where requirement_id=(select id from lb3_ids where name='slot1')$$,
  'mentor requests changes');
select results_eq($$select c.key from public.student_tasks t join public.student_board_columns c on c.id=t.column_id where t.id='b3600000-0000-4000-8000-000000000001'$$,
  array['draft_phase'], 'rejected card stays in Draft Phase');
select throws_ok($$select public.loopboard_set_task_document('b3600000-0000-4000-8000-000000000001',false)$$,
  'P0001','loopboard_document_exists','cannot unmark a card that already holds documents');

set local request.jwt.claims = '{"sub":"b3100000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$select body from public.workspace_comments where task_id='b3600000-0000-4000-8000-000000000001'$$,
  array['Add your research paragraph'], 'student sees the mentor note in the card thread');
select lives_ok($$insert into public.workspace_comments(student_id,author_id,body,task_id) values ('b3100000-0000-4000-8000-000000000001','b3100000-0000-4000-8000-000000000001','Fixed, uploading v2','b3600000-0000-4000-8000-000000000001')$$,
  'student replies in the card thread');
select throws_ok($$insert into public.workspace_comments(student_id,author_id,body,task_id) values ('b3100000-0000-4000-8000-000000000001','b3100000-0000-4000-8000-000000000001','cross card','b3600000-0000-4000-8000-000000000003')$$,
  '23503',null,'a thread comment cannot point at another student card');
insert into lb3_ids select 'sess2', session_id from public.create_document_upload_session((select id from lb3_ids where name='slot1'),'sop-v2.pdf','application/pdf',100);
select results_eq($$select public.finalize_student_document((select id from lb3_ids where name='sess2'),repeat('b',64),100) is not null$$,
  array[true], 'rejected document reopens upload (v2)');

reset role; -- scanner verdict (Phase 4D: staff review only clean documents)
update public.student_documents set scan_status='clean', scanned_at=now() where requirement_id=(select id from lb3_ids where name='slot1') and scan_status='pending';
set local role authenticated;
-- Mentor approves -> Completed
set local request.jwt.claims = '{"sub":"b3200000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$update public.student_documents set qc_status='approved', reviewed_by='b3200000-0000-4000-8000-000000000002', reviewed_at=now() where requirement_id=(select id from lb3_ids where name='slot1') and superseded_at is null$$,
  'mentor approves v2');
select results_eq($$select c.key from public.student_tasks t join public.student_board_columns c on c.id=t.column_id where t.id='b3600000-0000-4000-8000-000000000001'$$,
  array['completed'], 'approval moves the card to Completed');
select lives_ok($$update public.student_tasks set title='SOP writing (Uni A)' where id='b3600000-0000-4000-8000-000000000001'$$, 'mentor renames the card');
select results_eq($$select document_type from public.student_document_requirements where id=(select id from lb3_ids where name='slot1')$$,
  array['SOP writing (Uni A)'], 'slot name follows the card title');

reset role;
select results_eq($$select count(*)::bigint from public.student_tasks where document_requirement_id is not null and id='b3600000-0000-4000-8000-000000000004'$$,
  array[1::bigint], 'second SOP card owns its own slot');
delete from public.student_tasks where id='b3600000-0000-4000-8000-000000000004';
select results_eq($$select count(*)::bigint from public.student_document_requirements where student_id='b3100000-0000-4000-8000-000000000001' and requirement_kind='task'$$,
  array[1::bigint], 'deleting a card removes its empty slot only');

select * from finish();
rollback;
