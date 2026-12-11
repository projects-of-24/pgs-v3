begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

-- ── shape ──────────────────────────────────────────────────────────────────
select has_table('public', 'join_team_leads', 'join_team_leads table exists');
select col_default_is('public', 'join_team_leads', 'lead_source', 'JOIN THE TEAM', 'lead_source defaults to JOIN THE TEAM');
select col_default_is('public', 'join_team_leads', 'sync_status', 'PENDING', 'sync_status defaults to PENDING');

-- ── no direct browser access ───────────────────────────────────────────────
select is(has_table_privilege('anon', 'public.join_team_leads', 'SELECT'), false, 'anon cannot read join_team_leads');
select is(has_table_privilege('anon', 'public.join_team_leads', 'INSERT'), false, 'anon cannot insert join_team_leads');
select is(has_table_privilege('authenticated', 'public.join_team_leads', 'INSERT'), false, 'authenticated cannot insert join_team_leads');
select is(has_table_privilege('authenticated', 'public.join_team_leads', 'UPDATE'), false, 'authenticated cannot update join_team_leads');

-- ── checks ─────────────────────────────────────────────────────────────────
select throws_ok(
  $$insert into public.join_team_leads(name,email,phone,referral_interest) values ('A','a@example.test','1','  ')$$,
  '23514', null, 'blank referral interest is rejected (the API checks the live list)'
);
select throws_ok(
  $$insert into public.join_team_leads(name,email,phone,referral_interest) values ('  ','a@example.test','1','Reshare Courses')$$,
  '23514', null, 'blank name is rejected'
);

-- ── RLS: staff with leads.read can read, students cannot ───────────────────
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0280000-0000-4000-8000-000000000010','authenticated','authenticated','wl-admin@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0280000-0000-4000-8000-000000000020','authenticated','authenticated','wl-student@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0280000-0000-4000-8000-000000000010','admin','WL Admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id = 'd0280000-0000-4000-8000-000000000010';

insert into public.join_team_leads(name,email,phone,referral_interest,source_page)
values ('Priya Sharma','priya@example.test','+91 9800000000','Reshare Courses','/about');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0280000-0000-4000-8000-000000000010","role":"authenticated"}';
select is((select count(*)::int from public.join_team_leads where email='priya@example.test'), 1, 'admin (leads.read) can read leads');

set local request.jwt.claims = '{"sub":"d0280000-0000-4000-8000-000000000020","role":"authenticated"}';
select is((select count(*)::int from public.join_team_leads), 0, 'student sees no leads');

reset role;
-- ── rate-limit scope ───────────────────────────────────────────────────────
select ok(public.consume_request_rate_limit('public.join-team', repeat('a', 64)), 'public.join-team rate-limit scope exists');
select throws_ok(
  $$select public.consume_request_rate_limit('public.unknown', repeat('b', 64))$$,
  'P0001', 'invalid rate-limit scope', 'unknown scope still rejected'
);

select * from finish();
rollback;
