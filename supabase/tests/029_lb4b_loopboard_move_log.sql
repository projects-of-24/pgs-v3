-- LB-4b Loopboard: card moves are logged to audit_events and readable only by the board's people.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','b4100000-0000-4000-8000-000000000001','authenticated','authenticated','lb4b-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b4110000-0000-4000-8000-000000000011','authenticated','authenticated','lb4b-other@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b4200000-0000-4000-8000-000000000002','authenticated','authenticated','lb4b-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b4300000-0000-4000-8000-000000000003','authenticated','authenticated','lb4b-unrelated@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b4500000-0000-4000-8000-000000000005','authenticated','authenticated','lb4b-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('b4200000-0000-4000-8000-000000000002','mentor','LB4b Mentor'),
('b4300000-0000-4000-8000-000000000003','mentor','LB4b Unrelated'),
('b4500000-0000-4000-8000-000000000005','admin','LB4b Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'b4500000-0000-4000-8000-000000000005'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role
where sp.user_id::text like 'b4%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('b4100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months'),
('b4110000-0000-4000-8000-000000000011','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('b4200000-0000-4000-8000-000000000002','b4100000-0000-4000-8000-000000000001','b4500000-0000-4000-8000-000000000005');
select private.ensure_default_board_columns('b4100000-0000-4000-8000-000000000001','b4500000-0000-4000-8000-000000000005');

insert into public.student_tasks(id,student_id,column_id,title,created_by,updated_by)
select 'b4600000-0000-4000-8000-000000000001','b4100000-0000-4000-8000-000000000001',c.id,'SOP writing',
  'b4500000-0000-4000-8000-000000000005','b4500000-0000-4000-8000-000000000005'
from public.student_board_columns c where c.student_id='b4100000-0000-4000-8000-000000000001' and c.key='journey_map';

create temporary table lb4b_ids(name text primary key, id uuid);
grant select, insert on lb4b_ids to authenticated;

set local role authenticated;
-- Mentor marks the card as needing a document
set local request.jwt.claims = '{"sub":"b4200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into lb4b_ids select 'slot', public.loopboard_set_task_document('b4600000-0000-4000-8000-000000000001',true);

-- Student drags, then uploads
set local request.jwt.claims = '{"sub":"b4100000-0000-4000-8000-000000000001","role":"authenticated"}';
select public.loopboard_move_task('b4600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where key='in_progress'));
insert into lb4b_ids select 'sess', session_id from public.create_document_upload_session((select id from lb4b_ids where name='slot'),'sop.pdf','application/pdf',100);
select public.finalize_student_document((select id from lb4b_ids where name='sess'),repeat('c',64),100);

reset role; -- scanner verdict
update public.student_documents set scan_status='clean', scanned_at=now() where requirement_id=(select id from lb4b_ids where name='slot');
set local role authenticated;
-- Mentor approves
set local request.jwt.claims = '{"sub":"b4200000-0000-4000-8000-000000000002","role":"authenticated"}';
update public.student_documents set qc_status='approved', reviewed_by='b4200000-0000-4000-8000-000000000002', reviewed_at=now()
where requirement_id=(select id from lb4b_ids where name='slot');

-- 1-4 mentor reads the move log
select results_eq($$select count(*)::bigint from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  array[3::bigint], 'three moves logged: drag, upload, approval');
select set_eq($$select reason||':'||mover from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  array['moved:student','submitted:system','approved:system'], 'each move carries why and who: student drag, then automatic moves');
select set_eq($$select from_key||'>'||to_key from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  array['journey_map>in_progress','in_progress>draft_phase','draft_phase>completed'], 'from/to columns recorded');
select results_eq($$select count(distinct task_id)::bigint from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  array[1::bigint], 'moves point at the card');

-- 5 a mentor drag is labelled mentor
select public.loopboard_move_task('b4600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where student_id='b4100000-0000-4000-8000-000000000001' and key='in_progress'));
select results_eq($$select count(*)::bigint from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001') where mover='mentor' and from_key='completed' and to_key='in_progress'$$,
  array[1::bigint], 'mentor drag is labelled mentor');

-- 6 reordering inside a column is not a move
select public.loopboard_move_task('b4600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where student_id='b4100000-0000-4000-8000-000000000001' and key='in_progress'),0);
select results_eq($$select count(*)::bigint from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  array[4::bigint], 'reordering in the same column logs nothing');

-- 7-8 the student reads own moves, not raw audit rows
set local request.jwt.claims = '{"sub":"b4100000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$select count(*)::bigint from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  array[4::bigint], 'student reads the moves on own board');
select results_eq($$select count(*)::bigint from public.audit_events where event_type='loopboard.task.moved'$$,
  array[0::bigint], 'student cannot read audit_events directly');

-- 9-10 outsiders get the same not-found
set local request.jwt.claims = '{"sub":"b4110000-0000-4000-8000-000000000011","role":"authenticated"}';
select throws_ok($$select * from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  'P0001','loopboard_not_found','another student cannot read the move log');
set local request.jwt.claims = '{"sub":"b4300000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select * from public.loopboard_task_moves('b4100000-0000-4000-8000-000000000001')$$,
  'P0001','loopboard_not_found','unassigned mentor cannot read the move log');

-- 11 the audit row is append-only
reset role;
select throws_ok($$update public.audit_events set metadata='{}' where event_type='loopboard.task.moved'$$,
  'P0001',null,'move history cannot be edited');

select * from finish();
rollback;
