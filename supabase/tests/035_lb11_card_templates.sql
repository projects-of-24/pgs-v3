-- B2 Loopboard: card templates (super admin manages; staff apply as drafts; document on publish).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','bb100000-0000-4000-8000-000000000001','authenticated','authenticated','lb11-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','bb110000-0000-4000-8000-000000000011','authenticated','authenticated','lb11-other@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','bb200000-0000-4000-8000-000000000002','authenticated','authenticated','lb11-mentor@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bb500000-0000-4000-8000-000000000005','authenticated','authenticated','lb11-admin@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bb900000-0000-4000-8000-000000000009','authenticated','authenticated','lb11-super@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('bb200000-0000-4000-8000-000000000002','mentor','LB11 Mentor'),
('bb500000-0000-4000-8000-000000000005','admin','LB11 Admin'),
('bb900000-0000-4000-8000-000000000009','super_admin','LB11 Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'bb900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'bb%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('bb100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months'),
('bb110000-0000-4000-8000-000000000011','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('bb200000-0000-4000-8000-000000000002','bb100000-0000-4000-8000-000000000001','bb900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('bb100000-0000-4000-8000-000000000001','bb900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('bb110000-0000-4000-8000-000000000011','bb900000-0000-4000-8000-000000000009');

-- 1-3 only the super admin writes templates
set local role authenticated;
set local request.jwt.claims = '{"sub":"bb900000-0000-4000-8000-000000000009","role":"authenticated"}';
select lives_ok($$insert into public.loopboard_templates(id,name,created_by,updated_by) values ('bb700000-0000-4000-8000-000000000001','UK undergraduate','bb900000-0000-4000-8000-000000000009','bb900000-0000-4000-8000-000000000009')$$, 'super admin creates a template');
insert into public.loopboard_template_cards(template_id,title,needs_document,checklist,sort_order) values
('bb700000-0000-4000-8000-000000000001','Personal statement',true,array['  Outline  ','','Draft 1'],1),
('bb700000-0000-4000-8000-000000000001','Shortlist 5 universities',false,'{}',2);
select is((select checklist from public.loopboard_template_cards where title='Personal statement'), array['Outline','Draft 1'], 'checklist lines trimmed, blanks dropped');
set local request.jwt.claims = '{"sub":"bb500000-0000-4000-8000-000000000005","role":"authenticated"}';
select throws_ok($$insert into public.loopboard_templates(name,created_by,updated_by) values ('Admin try','bb500000-0000-4000-8000-000000000005','bb500000-0000-4000-8000-000000000005')$$, '42501', null, 'admin cannot create a template');
-- 4-5 mentor reads but cannot change
set local request.jwt.claims = '{"sub":"bb200000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_template_cards where template_id='bb700000-0000-4000-8000-000000000001'), 2, 'mentor reads template cards');
update public.loopboard_template_cards set title='Hacked' where template_id='bb700000-0000-4000-8000-000000000001';
reset role;
select is((select count(*)::int from public.loopboard_template_cards where title='Hacked'), 0, 'mentor cannot edit template cards');
-- 6 student reads nothing
set local role authenticated;
set local request.jwt.claims = '{"sub":"bb100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_templates), 0, 'students cannot read templates');

-- 7-11 mentor applies to their student: drafts, checklist, no slot yet
set local request.jwt.claims = '{"sub":"bb200000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.loopboard_apply_template('bb100000-0000-4000-8000-000000000001','bb700000-0000-4000-8000-000000000001'), 2, 'apply returns the card count');
reset role;
select is((select count(*)::int from public.student_tasks where student_id='bb100000-0000-4000-8000-000000000001' and status='draft'), 2, 'cards arrive as drafts');
select is((select count(*)::int from public.student_task_checklist_items ci join public.student_tasks t on t.id=ci.task_id where t.title='Personal statement' and t.student_id='bb100000-0000-4000-8000-000000000001'), 2, 'checklist copied');
select ok((select document_on_publish and document_requirement_id is null from public.student_tasks where title='Personal statement' and student_id='bb100000-0000-4000-8000-000000000001'), 'document waits for publish');
select is((select count(*)::int from public.student_document_requirements where student_id='bb100000-0000-4000-8000-000000000001' and requirement_kind='task'), 0, 'no Upload Your Docs slot while draft');
-- 12-13 publish makes the slot
set local role authenticated;
set local request.jwt.claims = '{"sub":"bb200000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.loopboard_set_card_live((select id from public.student_tasks where title='Personal statement' and student_id='bb100000-0000-4000-8000-000000000001'));
reset role;
select ok((select status='live' and document_requirement_id is not null and not document_on_publish from public.student_tasks where title='Personal statement' and student_id='bb100000-0000-4000-8000-000000000001'), 'publish makes the card live with its document slot');
select is((select document_type from public.student_document_requirements where student_id='bb100000-0000-4000-8000-000000000001' and requirement_kind='task'), 'Personal statement', 'slot named after the card');

-- 14-15 mentor cannot apply to someone else's student; archived template cannot be applied
set local role authenticated;
set local request.jwt.claims = '{"sub":"bb200000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$select public.loopboard_apply_template('bb110000-0000-4000-8000-000000000011','bb700000-0000-4000-8000-000000000001')$$, 'P0001', 'loopboard_not_found', 'mentor cannot apply to an unassigned student');
reset role;
update public.loopboard_templates set archived_at=now() where id='bb700000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"bb200000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$select public.loopboard_apply_template('bb100000-0000-4000-8000-000000000001','bb700000-0000-4000-8000-000000000001')$$, 'P0001', 'loopboard_not_found', 'archived template cannot be applied');
reset role;
-- 16 audit trail
select is((select count(*)::int from public.audit_events where event_type='loopboard.template.applied' and target_id='bb700000-0000-4000-8000-000000000001'), 1, 'apply is audited');

select * from finish();
rollback;
