-- R2a Loopboard: fellow-mentor access grants. A grant opens one student's Loopboard only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(33);

-- People: S student · M assigned mentor · F fellow (mentor) · F2 fellow (admin) · A admin · RO read-only · SA super admin
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','bc100000-0000-4000-8000-000000000001','authenticated','authenticated','lb12-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','bc200000-0000-4000-8000-000000000002','authenticated','authenticated','lb12-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bc300000-0000-4000-8000-000000000003','authenticated','authenticated','lb12-f@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bc310000-0000-4000-8000-000000000031','authenticated','authenticated','lb12-f2@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bc400000-0000-4000-8000-000000000004','authenticated','authenticated','lb12-a@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bc500000-0000-4000-8000-000000000005','authenticated','authenticated','lb12-ro@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bc900000-0000-4000-8000-000000000009','authenticated','authenticated','lb12-sa@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('bc200000-0000-4000-8000-000000000002','mentor','Mira Mentor'),
('bc300000-0000-4000-8000-000000000003','mentor','Priya Fellow'),
('bc310000-0000-4000-8000-000000000031','admin','Arun Fellow'),
('bc400000-0000-4000-8000-000000000004','admin','Asha Admin'),
('bc500000-0000-4000-8000-000000000005','read_only_staff','Ravi Readonly'),
('bc900000-0000-4000-8000-000000000009','super_admin','Sana Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'bc900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'bc%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('bc100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('bc200000-0000-4000-8000-000000000002','bc100000-0000-4000-8000-000000000001','bc900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('bc100000-0000-4000-8000-000000000001','bc900000-0000-4000-8000-000000000009');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,status,created_by,updated_by)
select v.id,'bc100000-0000-4000-8000-000000000001',c.id,v.t,v.o,v.st,'bc200000-0000-4000-8000-000000000002','bc200000-0000-4000-8000-000000000002'
from public.student_board_columns c,
 (values ('bc600000-0000-4000-8000-000000000001'::uuid,'SOP writing',1000,'live'),('bc600000-0000-4000-8000-000000000002'::uuid,'Secret draft',2000,'draft')) v(id,t,o,st)
where c.student_id='bc100000-0000-4000-8000-000000000001' and c.key='journey_map';
insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
('bc100000-0000-4000-8000-000000000001','bc200000-0000-4000-8000-000000000002','Card note for staff','staff_only','bc600000-0000-4000-8000-000000000001'),
('bc100000-0000-4000-8000-000000000001','bc200000-0000-4000-8000-000000000002','General thread, not a card','student_visible',null);
insert into public.student_document_requirements(id,student_id,document_type) values ('bc700000-0000-4000-8000-000000000001','bc100000-0000-4000-8000-000000000001','Passport');
insert into public.counselor_notes(student_id,author_id,body) values ('bc100000-0000-4000-8000-000000000001','bc200000-0000-4000-8000-000000000002','Private counselor note');
insert into public.premium_workspace_profiles(student_id) values ('bc100000-0000-4000-8000-000000000001') on conflict do nothing;

create temporary table g(name text primary key, id uuid);
grant select, insert on g to authenticated;

-- 1 before any grant
set local role authenticated;
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'fellow sees nothing before a grant');

-- 2-10 asking
set local request.jwt.claims = '{"sub":"bc200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into g select 'view', public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','view',30,'Second opinion on SOP');
select is((select status from public.loopboard_access_grants where id=(select id from g where name='view')), 'requested', 'assigned mentor request is waiting');
select throws_ok($$select public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc500000-0000-4000-8000-000000000005','view',30,'x')$$, 'P0001', 'loopboard_bad_grantee', 'read-only staff cannot be a fellow');
select throws_ok($$select public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc200000-0000-4000-8000-000000000002','view',30,'x')$$, 'P0001', 'loopboard_bad_grantee', 'the assigned mentor is not a fellow');
select throws_ok($$select public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc310000-0000-4000-8000-000000000031','view',91,'x')$$, 'P0001', 'loopboard_bad_access_request', 'more than 90 days is refused');
select throws_ok($$select public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','edit',30,'again')$$, 'P0001', 'loopboard_access_exists', 'one open request per person');
select throws_ok($$select public.loopboard_decide_access((select id from g where name='view'), true)$$, 'P0001', 'loopboard_not_found', 'mentor cannot approve');
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'a waiting request opens nothing');
select throws_ok($$select public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','view',30,'me')$$, 'P0001', 'loopboard_not_found', 'a fellow cannot ask for themselves');
set local request.jwt.claims = '{"sub":"bc400000-0000-4000-8000-000000000004","role":"authenticated"}';
select throws_ok($$select public.loopboard_decide_access((select id from g where name='view'), true)$$, 'P0001', 'loopboard_not_found', 'admin (not super) cannot approve');
reset role;
select ok((select count(*) from public.notifications where recipient_user_id='bc900000-0000-4000-8000-000000000009' and event_type='loopboard.access.requested') = 1, 'super admin is told about the request');

-- 12-20 view grant (super admin lowers days to 10)
set local role authenticated;
set local request.jwt.claims = '{"sub":"bc900000-0000-4000-8000-000000000009","role":"authenticated"}';
select lives_ok($$select public.loopboard_decide_access((select id from g where name='view'), true, null, 10)$$, 'super admin approves with fewer days');
reset role;
select ok((select expires_at between now() + interval '9 days 23 hours' and now() + interval '10 days 1 hour' from public.loopboard_access_grants where id=(select id from g where name='view')), 'expiry follows the lowered days');
set local role authenticated;
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where student_id='bc100000-0000-4000-8000-000000000001'), 2, 'view fellow sees the board, drafts included');
select is((select count(*)::int from public.workspace_comments where student_id='bc100000-0000-4000-8000-000000000001'), 1, 'view fellow sees card comments only, not the general thread');
select is((select count(*)::int from public.student_document_requirements where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'no document list');
select is((select count(*)::int from public.counselor_notes where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'no counselor notes');
select is((select count(*)::int from public.premium_workspace_profiles where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'no Premium profile');
select throws_ok($$select public.loopboard_move_task('bc600000-0000-4000-8000-000000000001', (select id from public.student_board_columns where student_id='bc100000-0000-4000-8000-000000000001' and key='in_progress'))$$, 'P0001', 'loopboard_not_found', 'view fellow cannot move');
select throws_ok($$insert into public.workspace_comments(student_id,author_id,body,task_id) values ('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','hi','bc600000-0000-4000-8000-000000000001')$$, '42501', null, 'view fellow cannot comment');
select lives_ok($$select public.loopboard_board_version('bc100000-0000-4000-8000-000000000001'); select * from public.loopboard_card_documents('bc100000-0000-4000-8000-000000000001')$$, 'view fellow gets refresh stamp and document progress');

-- 22-28 edit grant: card work yes; rules, documents and slots no
set local request.jwt.claims = '{"sub":"bc200000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.loopboard_revoke_access((select id from g where name='view'));
insert into g select 'edit', public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','edit',30,'Cover while I am away');
set local request.jwt.claims = '{"sub":"bc900000-0000-4000-8000-000000000009","role":"authenticated"}';
select public.loopboard_decide_access((select id from g where name='edit'), true);
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select lives_ok($$select public.loopboard_move_task('bc600000-0000-4000-8000-000000000001', (select id from public.student_board_columns where student_id='bc100000-0000-4000-8000-000000000001' and key='in_progress'))$$, 'edit fellow moves a card');
select lives_ok($$insert into public.workspace_comments(student_id,author_id,body,task_id) values ('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','Looks good','bc600000-0000-4000-8000-000000000001');
                  insert into public.student_task_checklist_items(task_id,student_id,body) values ('bc600000-0000-4000-8000-000000000001','bc100000-0000-4000-8000-000000000001','Trim intro')$$, 'edit fellow comments and adds a checklist item');
select lives_ok($$select public.loopboard_set_card_live('bc600000-0000-4000-8000-000000000002')$$, 'edit fellow publishes a draft');
update public.student_board_columns set student_can_drop = false where student_id='bc100000-0000-4000-8000-000000000001' and key='journey_map';
reset role;
select ok((select student_can_drop from public.student_board_columns where student_id='bc100000-0000-4000-8000-000000000001' and key='journey_map'), 'edit fellow cannot change column rules');
set local role authenticated;
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.loopboard_set_task_document('bc600000-0000-4000-8000-000000000001', true)$$, 'P0001', 'loopboard_not_found', 'edit fellow cannot make a document slot');
select throws_ok($$insert into public.student_tasks(student_id,column_id,title,document_requirement_id,created_by,updated_by) select 'bc100000-0000-4000-8000-000000000001',c.id,'Sneaky','bc700000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','bc300000-0000-4000-8000-000000000003' from public.student_board_columns c where c.student_id='bc100000-0000-4000-8000-000000000001' and c.key='journey_map'$$, 'P0001', 'loopboard_not_found', 'edit fellow cannot attach a document slot to a card');
reset role;

-- 29 expiry closes the board at once
update public.loopboard_access_grants set decided_at = now() - interval '31 days', expires_at = now() - interval '1 minute' where id=(select id from g where name='edit');
set local role authenticated;
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'expired grant opens nothing');

-- 30 super admin's own request is approved at once (D3)
set local request.jwt.claims = '{"sub":"bc900000-0000-4000-8000-000000000009","role":"authenticated"}';
insert into g select 'sa', public.loopboard_request_access('bc100000-0000-4000-8000-000000000001','bc300000-0000-4000-8000-000000000003','view',30,'Audit check');
reset role;
select is((select status from public.loopboard_access_grants where id=(select id from g where name='sa')), 'active', 'super admin request is approved at once');

-- 31-32 who sees what about access (D4)
set local role authenticated;
set local request.jwt.claims = '{"sub":"bc100000-0000-4000-8000-000000000001","role":"authenticated"}';
select ok((select count(*) = 1 and bool_and(reason is null) from public.loopboard_access_people('bc100000-0000-4000-8000-000000000001')), 'student sees who is helping, without the reasons');
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_shared_with_me()), 1, 'fellow sees the board under Shared with you');

-- 33-34 queue + revoke
select throws_ok($$select * from public.loopboard_access_queue()$$, 'P0001', 'loopboard_not_found', 'only approvers see the queue');
set local request.jwt.claims = '{"sub":"bc200000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.loopboard_revoke_access((select id from g where name='sa'));
set local request.jwt.claims = '{"sub":"bc300000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.student_tasks where student_id='bc100000-0000-4000-8000-000000000001'), 0, 'revoked by the assigned mentor: closed at once');
reset role;

select * from finish();
rollback;
