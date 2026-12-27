-- LB-5 Loopboard: one notification per move (not per renumbered row), mentor told about
-- student drags, and the board version changes on every kind of board change.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','b5100000-0000-4000-8000-000000000001','authenticated','authenticated','lb5-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b5110000-0000-4000-8000-000000000011','authenticated','authenticated','lb5-other@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b5200000-0000-4000-8000-000000000002','authenticated','authenticated','lb5-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','b5500000-0000-4000-8000-000000000005','authenticated','authenticated','lb5-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('b5200000-0000-4000-8000-000000000002','mentor','LB5 Mentor'),
('b5500000-0000-4000-8000-000000000005','admin','LB5 Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'b5500000-0000-4000-8000-000000000005'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role
where sp.user_id::text like 'b5%';
update public.profiles set full_name='Asha Lab' where id='b5100000-0000-4000-8000-000000000001';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('b5100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('b5200000-0000-4000-8000-000000000002','b5100000-0000-4000-8000-000000000001','b5500000-0000-4000-8000-000000000005');
select private.ensure_default_board_columns('b5100000-0000-4000-8000-000000000001','b5500000-0000-4000-8000-000000000005');

insert into public.student_tasks(id,student_id,column_id,title,sort_order,created_by,updated_by)
select v.id::uuid,'b5100000-0000-4000-8000-000000000001',c.id,v.title,v.ord,
  'b5500000-0000-4000-8000-000000000005','b5500000-0000-4000-8000-000000000005'
from (values
  ('b5600000-0000-4000-8000-000000000001','SOP writing',1000),
  ('b5600000-0000-4000-8000-000000000002','Passport scan',2000),
  ('b5600000-0000-4000-8000-000000000003','IELTS booking',3000)
) v(id,title,ord)
join public.student_board_columns c on c.student_id='b5100000-0000-4000-8000-000000000001' and c.key='in_progress';
-- the setup inserts notified the student; start counting from here
delete from public.notifications where student_id='b5100000-0000-4000-8000-000000000001';

create temporary table lb5_v(name text primary key, v text);
grant select, insert on lb5_v to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"b5100000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into lb5_v select 'start', public.loopboard_board_version('b5100000-0000-4000-8000-000000000001');

-- 1-2 reorder inside a column renumbers rows but notifies nobody
select public.loopboard_move_task('b5600000-0000-4000-8000-000000000003',(select id from public.student_board_columns where key='in_progress'),0);
reset role;
select results_eq($$select count(*)::bigint from public.notifications where student_id='b5100000-0000-4000-8000-000000000001' and recipient_kind='student'$$,
  array[0::bigint], 'reorder in the same column sends the student nothing');
select results_eq($$select count(*)::bigint from public.notifications where recipient_kind='staff' and event_type='loopboard.card_moved'$$,
  array[0::bigint], 'reorder in the same column sends the mentor nothing');

-- 3-6 one student drag = one student notification + one mentor notification
set local role authenticated;
set local request.jwt.claims = '{"sub":"b5100000-0000-4000-8000-000000000001","role":"authenticated"}';
select public.loopboard_move_task('b5600000-0000-4000-8000-000000000001',(select id from public.student_board_columns where key='draft_phase'),0);
reset role;
select results_eq($$select count(*)::bigint from public.notifications where student_id='b5100000-0000-4000-8000-000000000001' and recipient_kind='student' and event_type='task_change'$$,
  array[1::bigint], 'one drag = one board notification (siblings renumbered silently)');
select results_eq($$select count(*)::bigint from public.notifications where recipient_kind='staff' and recipient_user_id='b5200000-0000-4000-8000-000000000002' and event_type='loopboard.card_moved'$$,
  array[1::bigint], 'assigned mentor is told the student moved a card');
select results_eq($$select body from public.notifications where recipient_kind='staff' and event_type='loopboard.card_moved'$$,
  array['Asha Lab moved "SOP writing" from In Progress to Draft Phase.'], 'mentor notification says who, which card and where');
select results_eq($$select destination_path from public.notifications where recipient_kind='staff' and event_type='loopboard.card_moved'$$,
  array['/ops/students/b5100000-0000-4000-8000-000000000001'], 'mentor notification opens the student');

-- 7 a mentor drag does not notify the mentor
set local role authenticated;
set local request.jwt.claims = '{"sub":"b5200000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.loopboard_move_task('b5600000-0000-4000-8000-000000000002',(select id from public.student_board_columns where student_id='b5100000-0000-4000-8000-000000000001' and key='completed'));
reset role;
select results_eq($$select count(*)::bigint from public.notifications where recipient_kind='staff' and event_type='loopboard.card_moved'$$,
  array[1::bigint], 'mentor own drag sends no mentor notification');

-- 8 a real edit (title) still notifies the student
set local role authenticated;
set local request.jwt.claims = '{"sub":"b5200000-0000-4000-8000-000000000002","role":"authenticated"}';
update public.student_tasks set title='SOP writing (Uni A)', updated_by='b5200000-0000-4000-8000-000000000002' where id='b5600000-0000-4000-8000-000000000001';
reset role;
select results_eq($$select count(*)::bigint from public.notifications where student_id='b5100000-0000-4000-8000-000000000001' and recipient_kind='student' and event_type='task_change'$$,
  array[3::bigint], 'real card changes still notify the student (drag, mentor move, rename)');

-- 9-12 version changes with board changes, readable only by the board's people
set local role authenticated;
set local request.jwt.claims = '{"sub":"b5100000-0000-4000-8000-000000000001","role":"authenticated"}';
select isnt((select v from lb5_v where name='start'), public.loopboard_board_version('b5100000-0000-4000-8000-000000000001'),
  'board version changes after moves');
insert into lb5_v select 'before_comment', public.loopboard_board_version('b5100000-0000-4000-8000-000000000001');
insert into public.workspace_comments(student_id,author_id,body,task_id) values
('b5100000-0000-4000-8000-000000000001','b5100000-0000-4000-8000-000000000001','Done?','b5600000-0000-4000-8000-000000000001');
select isnt((select v from lb5_v where name='before_comment'), public.loopboard_board_version('b5100000-0000-4000-8000-000000000001'),
  'board version changes after a thread comment');
select is(public.loopboard_board_version('b5100000-0000-4000-8000-000000000001'), public.loopboard_board_version('b5100000-0000-4000-8000-000000000001'),
  'board version is stable when nothing changes');
set local request.jwt.claims = '{"sub":"b5110000-0000-4000-8000-000000000011","role":"authenticated"}';
select throws_ok($$select public.loopboard_board_version('b5100000-0000-4000-8000-000000000001')$$,
  'P0001','loopboard_not_found','another student cannot read the board version');

-- 13 LB-4b move log still written
reset role;
select results_eq($$select count(*)::bigint from public.audit_events where event_type='loopboard.task.moved' and metadata->>'student_id'='b5100000-0000-4000-8000-000000000001'$$,
  array[2::bigint], 'moves still land in the audit log');

select * from finish();
rollback;
