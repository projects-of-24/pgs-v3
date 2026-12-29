-- R1 Loopboard: parents see a static, safe board for their own child only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','b9100000-0000-4000-8000-000000000001','authenticated','authenticated','lb9-student@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b9110000-0000-4000-8000-000000000011','authenticated','authenticated','lb9-other@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b9300000-0000-4000-8000-000000000003','authenticated','authenticated','lb9-parent@example.test','',now(),'{}','{"pgs_context":"guardian"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b9310000-0000-4000-8000-000000000031','authenticated','authenticated','lb9-invited@example.test','',now(),'{}','{"pgs_context":"guardian"}',now(),now()),
('00000000-0000-0000-0000-000000000000','b9500000-0000-4000-8000-000000000005','authenticated','authenticated','lb9-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values ('b9500000-0000-4000-8000-000000000005','admin','LB9 Admin');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'b9%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('b9100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
select private.ensure_default_board_columns('b9100000-0000-4000-8000-000000000001','b9500000-0000-4000-8000-000000000005');
insert into public.student_tasks(id,student_id,column_id,title,details,accent,due_at,sort_order,created_by,updated_by)
select 'b9600000-0000-4000-8000-000000000001','b9100000-0000-4000-8000-000000000001',c.id,'Book IELTS','PRIVATE CARD TEXT','pink','2027-01-20',1000,
  'b9500000-0000-4000-8000-000000000005','b9500000-0000-4000-8000-000000000005'
from public.student_board_columns c where c.student_id='b9100000-0000-4000-8000-000000000001' and c.key='in_progress';
insert into public.student_task_checklist_items(task_id,student_id,body,done) values
('b9600000-0000-4000-8000-000000000001','b9100000-0000-4000-8000-000000000001','Pick centre',true),
('b9600000-0000-4000-8000-000000000001','b9100000-0000-4000-8000-000000000001','Pay fee',false);
update public.student_task_checklist_items set done=true where body='Pick centre';
insert into public.workspace_comments(student_id,author_id,body,visibility,task_id) values
('b9100000-0000-4000-8000-000000000001','b9500000-0000-4000-8000-000000000005','PRIVATE STAFF NOTE','staff_only','b9600000-0000-4000-8000-000000000001'),
('b9100000-0000-4000-8000-000000000001','b9500000-0000-4000-8000-000000000005','PRIVATE VISIBLE COMMENT','student_visible','b9600000-0000-4000-8000-000000000001');
insert into public.student_guardian_relationships(student_id,guardian_user_id,guardian_email,relationship_label,status,accepted_at) values
('b9100000-0000-4000-8000-000000000001','b9300000-0000-4000-8000-000000000003','lb9-parent@example.test','Mother','active',now()),
('b9100000-0000-4000-8000-000000000001','b9310000-0000-4000-8000-000000000031','lb9-invited@example.test','Father','invited',null);

create temporary table lb9_out(j jsonb);
grant select, insert on lb9_out to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"b9300000-0000-4000-8000-000000000003","role":"authenticated"}';
insert into lb9_out select public.guardian_student_board('b9100000-0000-4000-8000-000000000001');
reset role;

-- 1-5 the active parent sees the board shape and safe fields
select is((select jsonb_array_length(j->'columns') from lb9_out), 4, 'parent sees the 4 columns');
select is((select c->'cards'->0->>'title' from lb9_out, jsonb_array_elements(j->'columns') c where c->>'key'='in_progress'), 'Book IELTS', 'parent sees the card title in its column');
select is((select (c->'cards'->0->>'check_done') || '/' || (c->'cards'->0->>'check_total') from lb9_out, jsonb_array_elements(j->'columns') c where c->>'key'='in_progress'), '1/2', 'parent sees checklist progress');
select ok((select (c->'cards'->0->>'due_at') is not null from lb9_out, jsonb_array_elements(j->'columns') c where c->>'key'='in_progress'), 'parent sees the due date');
-- 5 nothing private in the payload
select ok((select j::text not like '%PRIVATE%' and j::text not like '%details%' and j::text not like '%Pick centre%' from lb9_out),
  'no card text, comments or checklist wording reach the parent');

-- 6-9 everyone else is refused with the same answer
set local role authenticated;
set local request.jwt.claims = '{"sub":"b9310000-0000-4000-8000-000000000031","role":"authenticated"}';
select throws_ok($$select public.guardian_student_board('b9100000-0000-4000-8000-000000000001')$$, '42501', null, 'invited (not yet accepted) parent is refused');
set local request.jwt.claims = '{"sub":"b9300000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.guardian_student_board('b9110000-0000-4000-8000-000000000011')$$, '42501', null, 'parent cannot open another student');
set local request.jwt.claims = '{"sub":"b9110000-0000-4000-8000-000000000011","role":"authenticated"}';
select throws_ok($$select public.guardian_student_board('b9100000-0000-4000-8000-000000000001')$$, '42501', null, 'another student is refused');
set local request.jwt.claims = '{"sub":"b9500000-0000-4000-8000-000000000005","role":"authenticated"}';
select throws_ok($$select public.guardian_student_board('b9100000-0000-4000-8000-000000000001')$$, '42501', null, 'staff do not use the parent reader');
reset role;

-- 10 revoked parent loses access at once
update public.student_guardian_relationships set status='revoked', revoked_at=now() where guardian_user_id='b9300000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims = '{"sub":"b9300000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.guardian_student_board('b9100000-0000-4000-8000-000000000001')$$, '42501', null, 'revoked parent is refused at once');
reset role;

select * from finish();
rollback;
