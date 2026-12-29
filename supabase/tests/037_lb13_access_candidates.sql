-- R2b Loopboard: the "ask a colleague" list. Names only, same people loopboard_request_access accepts.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

-- S student · M assigned mentor · F mentor · RO read-only staff · SA super admin
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','bd100000-0000-4000-8000-000000000001','authenticated','authenticated','lb13-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','bd200000-0000-4000-8000-000000000002','authenticated','authenticated','lb13-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bd300000-0000-4000-8000-000000000003','authenticated','authenticated','lb13-f@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bd500000-0000-4000-8000-000000000005','authenticated','authenticated','lb13-ro@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bd900000-0000-4000-8000-000000000009','authenticated','authenticated','lb13-sa@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('bd200000-0000-4000-8000-000000000002','mentor','Mira Mentor'),
('bd300000-0000-4000-8000-000000000003','mentor','Priya Fellow'),
('bd500000-0000-4000-8000-000000000005','read_only_staff','Ravi Readonly'),
('bd900000-0000-4000-8000-000000000009','super_admin','Sana Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'bd900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'bd%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('bd100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('bd200000-0000-4000-8000-000000000002','bd100000-0000-4000-8000-000000000001','bd900000-0000-4000-8000-000000000009');

set local role authenticated;
set local request.jwt.claims = '{"sub":"bd200000-0000-4000-8000-000000000002","role":"authenticated"}';
select ok(exists(select 1 from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001') where user_id='bd300000-0000-4000-8000-000000000003' and person='Priya Fellow'), 'mentor sees another mentor by name');
select ok(exists(select 1 from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001') where user_id='bd900000-0000-4000-8000-000000000009'), 'super admins can be asked too');
select ok(not exists(select 1 from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001') where user_id='bd500000-0000-4000-8000-000000000005'), 'read-only staff are never offered (D5)');
select ok(not exists(select 1 from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001') where user_id='bd200000-0000-4000-8000-000000000002'), 'the assigned mentor is not offered');
select lives_ok($$select public.loopboard_request_access('bd100000-0000-4000-8000-000000000001','bd300000-0000-4000-8000-000000000003','view',30,'Second opinion')$$, 'mentor asks for Priya');
select ok(not exists(select 1 from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001') where user_id='bd300000-0000-4000-8000-000000000003'), 'someone already asked is not offered again');

set local request.jwt.claims = '{"sub":"bd100000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select * from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001')$$, 'P0001', 'loopboard_not_found', 'the student cannot list staff');
set local request.jwt.claims = '{"sub":"bd300000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select * from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001')$$, 'P0001', 'loopboard_not_found', 'a mentor who does not manage the board cannot list staff');
set local request.jwt.claims = '{"sub":"bd500000-0000-4000-8000-000000000005","role":"authenticated"}';
select throws_ok($$select * from public.loopboard_access_candidates('bd100000-0000-4000-8000-000000000001')$$, 'P0001', 'loopboard_not_found', 'read-only staff cannot list staff');

select * from finish();
rollback;
