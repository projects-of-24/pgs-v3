begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

-- S: super admin · A: admin (leads.read) · U: student
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0480000-0000-4000-8000-00000000000a','authenticated','authenticated','medical-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0480000-0000-4000-8000-00000000000b','authenticated','authenticated','medical-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0480000-0000-4000-8000-00000000000c','authenticated','authenticated','medical-u@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0480000-0000-4000-8000-00000000000a','super_admin','Medical super admin','active'),
  ('d0480000-0000-4000-8000-00000000000b','admin','Medical admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0480000-%';

-- ── leads ──────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.medical_finance_leads', 'SELECT,INSERT'), 'visitors cannot touch medical leads');
select ok(not has_table_privilege('authenticated', 'public.medical_finance_leads', 'INSERT,UPDATE,DELETE'), 'signed-in users cannot write medical leads');
set local role service_role;
select lives_ok($$insert into public.medical_finance_leads(name,email,prep_stage) values ('Medical Lead','medical@example.test','1st year Prep')$$, 'medical lead without a phone');
select throws_ok($$insert into public.medical_finance_leads(name,email,prep_stage) values ('Medical Lead','medical@example.test',' ')$$, '23514', null, 'a blank answer is refused');
reset role;
select is((select lead_source || ' ' || sync_status || ' ' || email_status from public.medical_finance_leads where email='medical@example.test'), 'MEDICAL_PATHWAY_FINANCE PENDING PENDING', 'defaults');

-- ── options ────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.medical_prep_dropdown', 'SELECT') and has_table_privilege('service_role', 'public.medical_prep_dropdown', 'SELECT'), 'only the server reads the list for visitors');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0480000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.medical_finance_leads where email='medical@example.test'), 1, 'admin (leads.read) can read the lead');
select is((select count(*)::int from public.medical_prep_dropdown), 0, 'other staff see no options');
select throws_ok($$insert into public.medical_prep_dropdown(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add an option');

set local request.jwt.claims = '{"sub":"d0480000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from public.medical_finance_leads), 0, 'students see no leads');

set local request.jwt.claims = '{"sub":"d0480000-0000-4000-8000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into public.medical_prep_dropdown(label) values ('  Test   Stage ')$$, 'super admin adds an option');
select is((select label from public.medical_prep_dropdown order by position desc limit 1), 'Test Stage', 'spaces are tidied and it goes last');
delete from public.medical_prep_dropdown where position > (select min(position) from public.medical_prep_dropdown);
select throws_ok($$delete from public.medical_prep_dropdown$$, 'P0001', 'Keep at least one option in the popup.', 'the last option stays');
reset role;

select * from finish();
rollback;
