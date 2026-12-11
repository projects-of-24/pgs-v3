begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

-- S: super admin · M: staff without that role
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0450000-0000-4000-8000-00000000000a','authenticated','authenticated','popup-s@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0450000-0000-4000-8000-00000000000b','authenticated','authenticated','popup-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0450000-0000-4000-8000-00000000000a','super_admin','Popup super admin','active'),
  ('d0450000-0000-4000-8000-00000000000b','admin','Popup admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0450000-%';

-- Start from known rows, whatever the local database holds.
insert into public.join_team_drop_down(label) values ('Test keep');
delete from public.join_team_drop_down where label <> 'Test keep';

select ok(not has_table_privilege('anon', 'public.join_team_drop_down', 'SELECT'), 'visitors cannot read the table directly');
select ok(not has_table_privilege('anon', 'public.join_team_drop_down', 'INSERT'), 'visitors cannot add options');
select ok(has_table_privilege('service_role', 'public.join_team_drop_down', 'SELECT'), 'the server can read the options');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0450000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*) from public.join_team_drop_down), 0::bigint, 'other staff see no rows');
select throws_ok($$insert into public.join_team_drop_down(label) values ('Sneaky')$$, '42501', null, 'other staff cannot add');
update public.join_team_drop_down set label = 'Changed';
delete from public.join_team_drop_down;

set local request.jwt.claims = '{"sub":"d0450000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is((select string_agg(label, ',') from public.join_team_drop_down), 'Test keep', 'other staff could not edit or delete');
select lives_ok($$insert into public.join_team_drop_down(label) values ('  Run   Events ')$$, 'super admin adds an option');
select is((select label from public.join_team_drop_down order by position desc limit 1), 'Run Events', 'spaces are tidied and it goes last');
select throws_ok($$insert into public.join_team_drop_down(label) values ('run events')$$, '23505', null, 'the same option twice is refused');
select lives_ok($$update public.join_team_drop_down set label = 'Host Events' where label = 'Run Events'$$, 'super admin renames');
select lives_ok($$delete from public.join_team_drop_down where label = 'Test keep'$$, 'super admin deletes');
select throws_ok($$delete from public.join_team_drop_down$$, 'P0001', 'Keep at least one option in the popup.', 'the last option stays');
reset role;

select lives_ok($$insert into public.join_team_leads(name,email,phone,referral_interest) values ('Test Lead','t@example.com','9800000000','Host Events')$$,
  'a lead can hold an option added later');

select * from finish();
rollback;
