begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(22);

-- S: super admin · A: admin (leads.read) · U: student
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0460000-0000-4000-8000-00000000000a','authenticated','authenticated','loan-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0460000-0000-4000-8000-00000000000b','authenticated','authenticated','loan-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0460000-0000-4000-8000-00000000000c','authenticated','authenticated','loan-u@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0460000-0000-4000-8000-00000000000a','super_admin','Loan super admin','active'),
  ('d0460000-0000-4000-8000-00000000000b','admin','Loan admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0460000-%';

-- ── old name keeps working until the new code is live ──────────────────────
set local role service_role;
select lives_ok($$insert into public.website_leads(name,email,phone,referral_interest) values ('Old Code','old@example.test','9800000000','Reshare Courses') returning id$$, 'the old name still saves a lead');
select is((select lead_source || ' ' || sync_status from public.join_team_leads where email='old@example.test'), 'JOIN THE TEAM PENDING', 'it lands in join_team_leads with its defaults');
reset role;
select ok(not has_table_privilege('anon', 'public.website_leads', 'SELECT'), 'visitors cannot read the old name');

-- ── loan_leads ─────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.loan_leads', 'SELECT'), 'visitors cannot read loan leads');
select ok(not has_table_privilege('anon', 'public.loan_leads', 'INSERT'), 'visitors cannot insert loan leads');
select ok(not has_table_privilege('authenticated', 'public.loan_leads', 'INSERT'), 'signed-in users cannot insert loan leads');
select lives_ok($$insert into public.loan_leads(name,email,aiming,country) values ('Loan Lead','loan@example.test',array['Am I eligible for a loan?'],'USA')$$, 'phone is optional');
select is((select lead_source from public.loan_leads where email='loan@example.test'), 'LOAN', 'lead_source is LOAN');
select throws_ok($$insert into public.loan_leads(name,email,country) values ('Loan Lead','loan@example.test',' ')$$, '23514', null, 'blank country is refused');

-- ── options ────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.aiming_dropdown', 'SELECT'), 'visitors cannot read aiming_dropdown directly');
select ok(not has_table_privilege('anon', 'public.country_list_dropdown', 'SELECT'), 'visitors cannot read country_list_dropdown directly');
select ok(has_table_privilege('service_role', 'public.aiming_dropdown', 'SELECT') and has_table_privilege('service_role', 'public.country_list_dropdown', 'SELECT'), 'the server can read both lists');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0460000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.loan_leads where email='loan@example.test'), 1, 'admin (leads.read) can read loan leads');
select is((select count(*)::int from public.aiming_dropdown) + (select count(*)::int from public.country_list_dropdown), 0, 'other staff see no options');
select throws_ok($$insert into public.aiming_dropdown(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add an aim');
select throws_ok($$insert into public.country_list_dropdown(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add a country');

set local request.jwt.claims = '{"sub":"d0460000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from public.loan_leads), 0, 'students see no loan leads');

set local request.jwt.claims = '{"sub":"d0460000-0000-4000-8000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into public.country_list_dropdown(label) values ('  Test   Land ')$$, 'super admin adds a country');
select is((select label from public.country_list_dropdown order by position desc limit 1), 'Test Land', 'spaces are tidied and it goes last');
select throws_ok($$insert into public.country_list_dropdown(label) values ('test land')$$, '23505', null, 'the same country twice is refused');
select lives_ok($$delete from public.country_list_dropdown where label = 'Test Land'$$, 'super admin deletes a country');
delete from public.aiming_dropdown where position > (select min(position) from public.aiming_dropdown);
select throws_ok($$delete from public.aiming_dropdown$$, 'P0001', 'Keep at least one option in the popup.', 'the last aim stays');
reset role;

select * from finish();
rollback;
