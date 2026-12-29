-- B3 + B4 Loopboard: mentor drafts stay with staff; student suggestions wait for the mentor.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','ba100000-0000-4000-8000-000000000001','authenticated','authenticated','lb10-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','ba200000-0000-4000-8000-000000000002','authenticated','authenticated','lb10-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','ba300000-0000-4000-8000-000000000003','authenticated','authenticated','lb10-parent@example.test','',now(),'{}','{"pgs_context":"guardian"}',now(),now()),
('00000000-0000-0000-0000-000000000000','ba500000-0000-4000-8000-000000000005','authenticated','authenticated','lb10-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('ba200000-0000-4000-8000-000000000002','mentor','LB10 Mentor'),
('ba500000-0000-4000-8000-000000000005','admin','LB10 Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'ba500000-0000-4000-8000-000000000005'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'ba%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('ba100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('ba200000-0000-4000-8000-000000000002','ba100000-0000-4000-8000-000000000001','ba500000-0000-4000-8000-000000000005');
insert into public.student_guardian_relationships(student_id,guardian_user_id,guardian_email,relationship_label,status,accepted_at) values
('ba100000-0000-4000-8000-000000000001','ba300000-0000-4000-8000-000000000003','lb10-parent@example.test','Mother','active',now());
select private.ensure_default_board_columns('ba100000-0000-4000-8000-000000000001','ba500000-0000-4000-8000-000000000005');
delete from public.notifications where student_id='ba100000-0000-4000-8000-000000000001';

create temporary table lb10_v(name text primary key, v text);
grant select, insert on lb10_v to authenticated;

-- mentor writes a draft card with a checklist item and a comment
set local role authenticated;
set local request.jwt.claims = '{"sub":"ba100000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into lb10_v select 'student0', public.loopboard_board_version('ba100000-0000-4000-8000-000000000001');
set local request.jwt.claims = '{"sub":"ba200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into public.student_tasks(id,student_id,column_id,title,sort_order,status,created_by,updated_by)
select 'ba600000-0000-4000-8000-000000000001','ba100000-0000-4000-8000-000000000001',c.id,'Secret draft',1000,'draft',
  'ba200000-0000-4000-8000-000000000002','ba200000-0000-4000-8000-000000000002'
from public.student_board_columns c where c.student_id='ba100000-0000-4000-8000-000000000001' and c.key='journey_map';
insert into public.student_task_checklist_items(task_id,student_id,body) values
('ba600000-0000-4000-8000-000000000001','ba100000-0000-4000-8000-000000000001','Draft item');
insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
('ba100000-0000-4000-8000-000000000001','ba200000-0000-4000-8000-000000000002','Draft note','student_visible','ba600000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.student_tasks where id='ba600000-0000-4000-8000-000000000001'), 1, 'mentor sees the draft');
select throws_ok($$select public.loopboard_set_task_document('ba600000-0000-4000-8000-000000000001', true)$$, 'P0001', 'loopboard_card_not_live', 'a draft cannot ask for a document yet');

-- 3-8 the student sees none of it
set local request.jwt.claims = '{"sub":"ba100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where id='ba600000-0000-4000-8000-000000000001'), 0, 'student cannot read the draft');
select is((select count(*)::int from public.student_task_checklist_items where task_id='ba600000-0000-4000-8000-000000000001'), 0, 'student cannot read the draft checklist');
select is((select count(*)::int from public.workspace_comments where task_id='ba600000-0000-4000-8000-000000000001'), 0, 'comment on a draft was forced staff-only');
select is(public.loopboard_board_version('ba100000-0000-4000-8000-000000000001'), (select v from lb10_v where name='student0'), 'student board fingerprint unchanged by the draft');
select throws_ok($$select public.loopboard_move_task('ba600000-0000-4000-8000-000000000001', (select id from public.student_board_columns where student_id='ba100000-0000-4000-8000-000000000001' and key='in_progress'))$$, 'P0001', 'loopboard_not_found', 'student cannot move a draft');
reset role;
select is((select count(*)::int from public.notifications where student_id='ba100000-0000-4000-8000-000000000001'), 0, 'no student notification for a draft');

-- 9 parent does not see the draft
set local role authenticated;
set local request.jwt.claims = '{"sub":"ba300000-0000-4000-8000-000000000003","role":"authenticated"}';
select ok(public.guardian_student_board('ba100000-0000-4000-8000-000000000001')::text not like '%Secret draft%', 'parent does not see the draft');

-- 10-11 publish: student now sees it and gets a notification
set local request.jwt.claims = '{"sub":"ba200000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$select public.loopboard_set_card_live('ba600000-0000-4000-8000-000000000001')$$, 'mentor publishes the draft');
set local request.jwt.claims = '{"sub":"ba100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where id='ba600000-0000-4000-8000-000000000001'), 1, 'student sees the published card');
reset role;
-- 12 no going back to draft
select throws_ok($$update public.student_tasks set status='draft' where id='ba600000-0000-4000-8000-000000000001'$$, 'P0001', 'loopboard_status_change', 'a live card cannot go back to draft');

-- 13-17 student suggestions
set local role authenticated;
set local request.jwt.claims = '{"sub":"ba100000-0000-4000-8000-000000000001","role":"authenticated"}';
create temporary table lb10_s(id uuid);
grant select, insert on lb10_s to authenticated;
insert into lb10_s select public.loopboard_suggest_card('Visit open day', 'March, if I can');
select is((select status from public.student_tasks where id=(select id from lb10_s)), 'suggested', 'student suggestion is saved as suggested');
select throws_ok($$select public.loopboard_move_task((select id from lb10_s), (select id from public.student_board_columns where student_id='ba100000-0000-4000-8000-000000000001' and key='in_progress'))$$, 'P0001', 'loopboard_card_not_live', 'student cannot move a waiting suggestion');
select throws_ok($$insert into public.student_tasks(student_id,column_id,title,status,created_by,updated_by) select 'ba100000-0000-4000-8000-000000000001',id,'x','live','ba100000-0000-4000-8000-000000000001','ba100000-0000-4000-8000-000000000001' from public.student_board_columns where student_id='ba100000-0000-4000-8000-000000000001' and key='journey_map'$$, '42501', null, 'student cannot add a live card directly');
select public.loopboard_suggest_card('S2'); select public.loopboard_suggest_card('S3'); select public.loopboard_suggest_card('S4'); select public.loopboard_suggest_card('S5');
select throws_ok($$select public.loopboard_suggest_card('S6')$$, 'P0001', 'loopboard_suggestions_full', 'at most 5 waiting suggestions');
reset role;
select is((select count(*)::int from public.notifications where recipient_user_id='ba200000-0000-4000-8000-000000000002' and event_type='loopboard.card_suggested'), 5, 'mentor notified once per suggestion');

-- 18-20 mentor accepts one, declines one; student withdraws one
set local role authenticated;
set local request.jwt.claims = '{"sub":"ba200000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.loopboard_set_card_live((select id from lb10_s));
select public.loopboard_decline_suggestion((select id from public.student_tasks where title='S2' and student_id='ba100000-0000-4000-8000-000000000001'));
select is((select status from public.student_tasks where id=(select id from lb10_s)), 'live', 'accepted suggestion becomes a live card');
reset role;
select is((select count(*)::int from public.notifications where student_id='ba100000-0000-4000-8000-000000000001' and title like 'Your mentor declined%'), 1, 'student told when a suggestion is declined');
set local role authenticated;
set local request.jwt.claims = '{"sub":"ba100000-0000-4000-8000-000000000001","role":"authenticated"}';
select public.loopboard_withdraw_suggestion((select id from public.student_tasks where title='S3' and student_id='ba100000-0000-4000-8000-000000000001'));
select is((select count(*)::int from public.student_tasks where student_id='ba100000-0000-4000-8000-000000000001' and status='suggested'), 2, 'withdrawn and declined suggestions are gone');
reset role;

select * from finish();
rollback;
