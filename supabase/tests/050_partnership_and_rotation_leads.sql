begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(19);

-- S: super admin · A: admin (leads.read) · U: student
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0500000-0000-4000-8000-00000000000a','authenticated','authenticated','partner-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0500000-0000-4000-8000-00000000000b','authenticated','authenticated','partner-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0500000-0000-4000-8000-00000000000c','authenticated','authenticated','partner-u@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0500000-0000-4000-8000-00000000000a','super_admin','Partner super admin','active'),
  ('d0500000-0000-4000-8000-00000000000b','admin','Partner admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0500000-%';

-- ── leads ──────────────────────────────────────────────────────────────────
select ok(not bool_or(has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT')), 'visitors cannot touch the leads') from (values ('partnership_leads'),('rotation_enquiry_leads'),('rotation_document_leads')) v(t);
select ok(not bool_or(has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE')), 'signed-in users cannot write leads') from (values ('partnership_leads'),('rotation_enquiry_leads'),('rotation_document_leads')) v(t);
set local role service_role;
select lives_ok($$insert into public.partnership_leads(name,email,aiming) values ('Uni Lead','uni@example.test',array['University Visits'])$$, 'partnership lead without a phone');
select lives_ok($$insert into public.rotation_enquiry_leads(name,email,describes_best) values ('Rot Lead','rot@example.test','Pre-Step 1')$$, 'rotation enquiry with every switch off');
select lives_ok($$insert into public.rotation_document_leads(name,email,describes_best) values ('Doc Lead','doc@example.test','Pre-Step 2')$$, 'rotation documents lead');
select throws_ok($$insert into public.rotation_enquiry_leads(name,email,describes_best) values ('Rot Lead','rot@example.test',' ')$$, '23514', null, 'a blank answer is refused');
select throws_ok($$insert into public.rotation_document_leads(name,email) values ('Doc Lead','doc@example.test')$$, '23502', null, 'a missing answer is refused');
reset role;
select is((select lead_source from public.partnership_leads where email='uni@example.test'), 'PARTNERSHIP_ENQUIRY', 'partnership lead source');
select is((select lead_source from public.rotation_enquiry_leads where email='rot@example.test'), 'ROTATION_ENQUIRY', 'rotation enquiry lead source');
select is((select lead_source from public.rotation_document_leads where email='doc@example.test'), 'ROTATION_DOCUMENTS', 'rotation documents lead source');

-- ── options ────────────────────────────────────────────────────────────────
select ok(bool_and(not has_table_privilege('anon', 'public.' || t, 'SELECT') and has_table_privilege('service_role', 'public.' || t, 'SELECT')), 'only the server reads the lists for visitors') from (values ('partnership_aiming_dropdown'),('rotation_enquiry_aims_dropdown'),('rotation_best_dropdown')) v(t);

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0500000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.partnership_leads where email='uni@example.test') + (select count(*)::int from public.rotation_enquiry_leads where email='rot@example.test') + (select count(*)::int from public.rotation_document_leads where email='doc@example.test'), 3, 'admin (leads.read) can read the leads');
select is((select count(*)::int from public.partnership_aiming_dropdown) + (select count(*)::int from public.rotation_enquiry_aims_dropdown) + (select count(*)::int from public.rotation_best_dropdown), 0, 'other staff see no options');
select throws_ok($$insert into public.rotation_best_dropdown(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add an option');

set local request.jwt.claims = '{"sub":"d0500000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from public.partnership_leads) + (select count(*)::int from public.rotation_enquiry_leads) + (select count(*)::int from public.rotation_document_leads), 0, 'students see no leads');

set local request.jwt.claims = '{"sub":"d0500000-0000-4000-8000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into public.partnership_aiming_dropdown(label) values ('  Test   Aim ')$$, 'super admin adds an aim');
select is((select label from public.partnership_aiming_dropdown order by position desc limit 1), 'Test Aim', 'spaces are tidied and it goes last');
select lives_ok($$insert into public.rotation_enquiry_aims_dropdown(label) values ('Test Aim')$$, 'super admin adds a rotation aim');
delete from public.rotation_best_dropdown where position > (select min(position) from public.rotation_best_dropdown);
select throws_ok($$delete from public.rotation_best_dropdown$$, 'P0001', 'Keep at least one option in the popup.', 'the last option stays');
reset role;

select * from finish();
rollback;
