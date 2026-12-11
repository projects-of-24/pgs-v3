begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

-- S: super admin · A: admin (leads.read) · U: student
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0490000-0000-4000-8000-00000000000a','authenticated','authenticated','blueprint-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0490000-0000-4000-8000-00000000000b','authenticated','authenticated','blueprint-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0490000-0000-4000-8000-00000000000c','authenticated','authenticated','blueprint-u@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0490000-0000-4000-8000-00000000000a','super_admin','Blueprint super admin','active'),
  ('d0490000-0000-4000-8000-00000000000b','admin','Blueprint admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0490000-%';

-- ── leads ──────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.financial_leads', 'SELECT,INSERT'), 'visitors cannot touch blueprint leads');
select ok(not has_table_privilege('authenticated', 'public.financial_leads', 'INSERT,UPDATE,DELETE'), 'signed-in users cannot write blueprint leads');
set local role service_role;
select lives_ok($$insert into public.financial_leads(name,email,study_stage) values ('Blueprint Lead','blueprint@example.test','Shortlisting countries')$$, 'blueprint lead without a phone');
select throws_ok($$insert into public.financial_leads(name,email,study_stage) values ('Blueprint Lead','blueprint@example.test',' ')$$, '23514', null, 'a blank answer is refused');
reset role;
select is((select lead_source || ' ' || sync_status || ' ' || email_status from public.financial_leads where email='blueprint@example.test'), 'FINANCIAL_BLUEPRINTS PENDING PENDING', 'defaults');

-- ── options ────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.financial_drop_down', 'SELECT') and has_table_privilege('service_role', 'public.financial_drop_down', 'SELECT'), 'only the server reads the list for visitors');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0490000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.financial_leads where email='blueprint@example.test'), 1, 'admin (leads.read) can read the lead');
select is((select count(*)::int from public.financial_drop_down), 0, 'other staff see no options');
select throws_ok($$insert into public.financial_drop_down(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add an option');

set local request.jwt.claims = '{"sub":"d0490000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from public.financial_leads), 0, 'students see no leads');

set local request.jwt.claims = '{"sub":"d0490000-0000-4000-8000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into public.financial_drop_down(label) values ('  Test   Stage ')$$, 'super admin adds an option');
select is((select label from public.financial_drop_down order by position desc limit 1), 'Test Stage', 'spaces are tidied and it goes last');
delete from public.financial_drop_down where position > (select min(position) from public.financial_drop_down);
select throws_ok($$delete from public.financial_drop_down$$, 'P0001', 'Keep at least one option in the popup.', 'the last option stays');
reset role;

select * from finish();
rollback;
