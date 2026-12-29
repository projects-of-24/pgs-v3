-- B8 Loopboard: the student's when/where plan on a card.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','c3100000-0000-4000-8000-000000000001','authenticated','authenticated','lb19-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','c3110000-0000-4000-8000-000000000011','authenticated','authenticated','lb19-o@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','c3200000-0000-4000-8000-000000000002','authenticated','authenticated','lb19-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','c3900000-0000-4000-8000-000000000009','authenticated','authenticated','lb19-sa@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('c3200000-0000-4000-8000-000000000002','mentor','Moe Mentor'),
('c3900000-0000-4000-8000-000000000009','super_admin','Sid Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'c3900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'c3%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('c3100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months'),
('c3110000-0000-4000-8000-000000000011','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('c3200000-0000-4000-8000-000000000002','c3100000-0000-4000-8000-000000000001','c3900000-0000-4000-8000-000000000009'),
('c3200000-0000-4000-8000-000000000002','c3110000-0000-4000-8000-000000000011','c3900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('c3100000-0000-4000-8000-000000000001','c3900000-0000-4000-8000-000000000009');
select private.ensure_default_board_columns('c3110000-0000-4000-8000-000000000011','c3900000-0000-4000-8000-000000000009');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,status,created_by,updated_by)
select v.id::uuid, v.sid::uuid, c.id, v.title, v.so, v.st, 'c3200000-0000-4000-8000-000000000002','c3200000-0000-4000-8000-000000000002'
from (values
  ('c3600000-0000-4000-8000-00000000000a','c3100000-0000-4000-8000-000000000001','A shortlist',1000,'live'),
      ('c3600000-0000-4000-8000-00000000000d','c3100000-0000-4000-8000-000000000001','D draft',4000,'draft'),
  ('c3600000-0000-4000-8000-00000000000e','c3110000-0000-4000-8000-000000000011','Other student card',1000,'live')) v(id,sid,title,so,st)
join public.student_board_columns c on c.student_id = v.sid::uuid and c.key = 'journey_map';

set local role authenticated;
set local request.jwt.claims = '{"sub":"c3100000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000a','  Tonight ','Home')$$, 'student saves a plan on a live card');
select is((select plan_when || ' @ ' || plan_where from public.student_tasks where id = 'c3600000-0000-4000-8000-00000000000a'), 'Tonight @ Home', 'student reads the plan back, trimmed');
select lives_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000a','','College library')$$, 'blank clears one field');
select is((select coalesce(plan_when,'(none)') || ' @ ' || plan_where from public.student_tasks where id = 'c3600000-0000-4000-8000-00000000000a'), '(none) @ College library', 'when cleared, where kept');
select throws_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000a','xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx','Home')$$, 'P0001', 'loopboard_plan_invalid', 'over 120 characters is refused');
select throws_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000a',E'Tonight\nlate','Home')$$, 'P0001', 'loopboard_plan_invalid', 'line breaks are refused');
select throws_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000d','Tonight','Home')$$, 'P0001', 'loopboard_not_found', 'a draft is invisible to the student');
select throws_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000e','Tonight','Home')$$, 'P0001', 'loopboard_not_found', 'another student''s card is not found');
update public.student_tasks set plan_when = 'Hacked' where id = 'c3600000-0000-4000-8000-00000000000a';
select is((select plan_when from public.student_tasks where id = 'c3600000-0000-4000-8000-00000000000a'), null, 'a direct update by the student changes nothing');
select lives_ok($$select public.loopboard_set_card_plan(public.loopboard_suggest_card('My own idea'),'This weekend','Café')$$, 'student plans their own suggestion');
select is((select count(*)::int from public.loopboard_snippets where kind in ('plan_when','plan_where')) > 0, true, 'student sees the plan quick picks');
select is((select count(*)::int from public.loopboard_snippets where kind = 'reply_staff'), 0, 'student still cannot see staff quick replies');

set local request.jwt.claims = '{"sub":"c3200000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$select public.loopboard_set_card_plan('c3600000-0000-4000-8000-00000000000a','Tonight','Home')$$, 'P0001', 'loopboard_plan_student_only', 'the mentor cannot write the plan');
select is((select plan_where from public.student_tasks where id = 'c3600000-0000-4000-8000-00000000000a'), 'College library', 'the mentor reads the plan');

set local request.jwt.claims = '{"sub":"c3900000-0000-4000-8000-000000000009","role":"authenticated"}';
select is(public.loopboard_save_snippets('plan_where', array['Home','Library']), 2, 'super admin edits the where list');
select throws_ok($$select public.loopboard_save_snippets('plan_when', array['xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'])$$, 'P0001', 'loopboard_snippet_invalid', 'plan picks are 120 characters at most');

reset role;
select ok(exists (select 1 from public.audit_events where event_type = 'loopboard.card.plan' and target_id = 'c3600000-0000-4000-8000-00000000000a'), 'saving a plan is audited');
select * from finish();
rollback;
