-- R3 Loopboard: @mentions. Picked ids are re-checked; a mention never gives access.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(22);

-- S student · M assigned mentor · F mentor (no access) · F2 mentor (no access) · A admin (read_all) · X plain user · SA super admin
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','be100000-0000-4000-8000-000000000001','authenticated','authenticated','lb14-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','be200000-0000-4000-8000-000000000002','authenticated','authenticated','lb14-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','be300000-0000-4000-8000-000000000003','authenticated','authenticated','lb14-f@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','be310000-0000-4000-8000-000000000031','authenticated','authenticated','lb14-f2@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','be400000-0000-4000-8000-000000000004','authenticated','authenticated','lb14-a@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','be800000-0000-4000-8000-000000000008','authenticated','authenticated','lb14-x@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','be900000-0000-4000-8000-000000000009','authenticated','authenticated','lb14-sa@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('be200000-0000-4000-8000-000000000002','mentor','Mira Mentor'),
('be300000-0000-4000-8000-000000000003','mentor','Priya Fellow'),
('be310000-0000-4000-8000-000000000031','mentor','Kiran Fellow'),
('be400000-0000-4000-8000-000000000004','admin','Asha Admin'),
('be900000-0000-4000-8000-000000000009','super_admin','Sana Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'be900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'be%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('be100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('be200000-0000-4000-8000-000000000002','be100000-0000-4000-8000-000000000001','be900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('be100000-0000-4000-8000-000000000001','be900000-0000-4000-8000-000000000009');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,created_by,updated_by)
select 'be600000-0000-4000-8000-000000000001','be100000-0000-4000-8000-000000000001',c.id,'SOP writing',1000,'be200000-0000-4000-8000-000000000002','be200000-0000-4000-8000-000000000002'
from public.student_board_columns c where c.student_id='be100000-0000-4000-8000-000000000001' and c.key='journey_map';
create temporary table w(tag text, user_id uuid, person text);
grant select, insert on w to authenticated;

set local role authenticated;
-- student
set local request.jwt.claims = '{"sub":"be100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_mentionable('be100000-0000-4000-8000-000000000001')), 1, 'student can mention only their mentor (no fellows yet)');
insert into w select 'student', * from public.loopboard_post_comment('be600000-0000-4000-8000-000000000001','@Mira Mentor please check','student_visible',
  array['be200000-0000-4000-8000-000000000002','be300000-0000-4000-8000-000000000003']::uuid[]);
select is((select count(*)::int from w where tag='student'), 0, 'nobody waiting');
select throws_ok($$select * from public.loopboard_post_comment('be600000-0000-4000-8000-000000000001','secret','staff_only','{}')$$, '42501', null, 'student cannot post a staff-only note');
reset role;
select is((select string_agg(mentioned_user_id::text || ':' || state, ',') from public.loopboard_comment_mentions where student_id='be100000-0000-4000-8000-000000000001'),
  'be200000-0000-4000-8000-000000000002:notified', 'only the allowed pick was saved (a forged id is dropped)');
select is((select count(*)::int from public.notifications where recipient_user_id='be200000-0000-4000-8000-000000000002' and event_type='loopboard.mentioned'), 1, 'mentor is told');
select ok((select destination_path = '/workspace/loopboard?student=be100000-0000-4000-8000-000000000001' and body like '% mentioned you on %''s card "SOP writing": @Mira Mentor please check'
           from public.notifications where recipient_user_id='be200000-0000-4000-8000-000000000002' and event_type='loopboard.mentioned'), 'the notification names the card and opens the board');

-- mentor
set local role authenticated;
set local request.jwt.claims = '{"sub":"be200000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select can_see from public.loopboard_mentionable('be100000-0000-4000-8000-000000000001') where user_id='be300000-0000-4000-8000-000000000003'), false, 'mentor sees Priya cannot see the board');
select is((select can_see from public.loopboard_mentionable('be100000-0000-4000-8000-000000000001') where user_id='be400000-0000-4000-8000-000000000004'), true, 'an admin with read_all can see it');
select ok(not exists(select 1 from public.loopboard_mentionable('be100000-0000-4000-8000-000000000001') where user_id='be200000-0000-4000-8000-000000000002'), 'you are not offered yourself');
insert into w select 'mentor', * from public.loopboard_post_comment('be600000-0000-4000-8000-000000000001','@Priya Fellow @Asha Admin @Kiran Fellow thoughts?','student_visible',
  array['be300000-0000-4000-8000-000000000003','be400000-0000-4000-8000-000000000004','be310000-0000-4000-8000-000000000031','be200000-0000-4000-8000-000000000002']::uuid[]);
select is((select string_agg(person, ',' order by person) from w where tag='mentor'), 'Kiran Fellow,Priya Fellow', 'the two without access come back as waiting');
select throws_ok($$select * from public.loopboard_post_comment('be600000-0000-4000-8000-000000000001','too many','student_visible',
  array(select gen_random_uuid() from generate_series(1,11)))$$, 'P0001', 'loopboard_too_many_mentions', 'at most 10 mentions');
insert into w select 'note', * from public.loopboard_post_comment('be600000-0000-4000-8000-000000000001','@Asha Admin staff only','staff_only',
  array['be400000-0000-4000-8000-000000000004']::uuid[]);
reset role;
select is((select count(*)::int from public.notifications where recipient_user_id in ('be300000-0000-4000-8000-000000000003','be310000-0000-4000-8000-000000000031') and event_type='loopboard.mentioned'), 0, 'nobody without access is told');
select is((select count(*)::int from public.notifications where recipient_user_id='be400000-0000-4000-8000-000000000004' and event_type='loopboard.mentioned'), 2, 'admin is told twice (thread + staff note)');
select is((select count(*)::int from public.loopboard_comment_mentions where mentioned_user_id='be200000-0000-4000-8000-000000000002' and student_id='be100000-0000-4000-8000-000000000001'), 1, 'self-mention is dropped');

-- student reads mentions: only on comments they can read
set local role authenticated;
set local request.jwt.claims = '{"sub":"be100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_comment_mentions), 4, 'student reads mentions of visible comments only (not the staff note)');
select throws_ok($$select * from public.loopboard_record_mentions((select id from public.workspace_comments where body like '@Priya%' limit 1), array['be200000-0000-4000-8000-000000000002']::uuid[])$$, 'P0001', 'loopboard_not_found', 'nobody adds mentions to someone else''s comment');
-- outsider
set local request.jwt.claims = '{"sub":"be800000-0000-4000-8000-000000000008","role":"authenticated"}';
select throws_ok($$select * from public.loopboard_mentionable('be100000-0000-4000-8000-000000000001')$$, 'P0001', 'loopboard_not_found', 'an outsider cannot list names');

-- approve Priya → her waiting mention is sent; decline Kiran → stays silent
set local request.jwt.claims = '{"sub":"be200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into w select 'gp', public.loopboard_request_access('be100000-0000-4000-8000-000000000001','be300000-0000-4000-8000-000000000003','view',30,'Mentioned on SOP'), null;
insert into w select 'gk', public.loopboard_request_access('be100000-0000-4000-8000-000000000001','be310000-0000-4000-8000-000000000031','view',30,'Mentioned on SOP'), null;
set local request.jwt.claims = '{"sub":"be900000-0000-4000-8000-000000000009","role":"authenticated"}';
select lives_ok($$select public.loopboard_decide_access((select user_id from w where tag='gp'), true)$$, 'super admin approves Priya');
select lives_ok($$select public.loopboard_decide_access((select user_id from w where tag='gk'), false)$$, 'super admin declines Kiran');
reset role;
select is((select count(*)::int from public.notifications where recipient_user_id='be300000-0000-4000-8000-000000000003' and event_type='loopboard.mentioned'), 1, 'Priya gets her mention after approval');
select is((select state from public.loopboard_comment_mentions where mentioned_user_id='be310000-0000-4000-8000-000000000031'), 'waiting_access', 'Kiran''s mention stays waiting and silent');
select ok(private.staff_notification_destination_is_safe('/workspace/loopboard?student=be100000-0000-4000-8000-000000000001')
          and private.staff_notification_destination_is_safe('/workspace/loopboard/access')
          and not private.staff_notification_destination_is_safe('/workspace/students/be100000-0000-4000-8000-000000000001')
          and not private.staff_notification_destination_is_safe('/workspace/loopboard?student=x&next=//evil.example'), 'only the board and queue links were added');

select * from finish();
rollback;
