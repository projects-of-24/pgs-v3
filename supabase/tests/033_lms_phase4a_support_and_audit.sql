begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0330000-0000-4000-8000-00000000000a','authenticated','authenticated','lms4a-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0330000-0000-4000-8000-00000000000b','authenticated','authenticated','lms4a-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0330000-0000-4000-8000-00000000000c','authenticated','authenticated','lms4a-c@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0330000-0000-4000-8000-00000000000a','mentor','Ticket creator A','active'),
  ('d0330000-0000-4000-8000-00000000000b','mentor','Ticket creator B','active'),
  ('d0330000-0000-4000-8000-00000000000c','mentor','Desk agent C','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0330000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0330000-0000-4000-8000-00000000000a','lms-teach-help'),
  ('d0330000-0000-4000-8000-00000000000b','lms-teach-help'),
  ('d0330000-0000-4000-8000-00000000000c','lms-admin-support');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0330000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_ok($$select public.lms_teach_ticket_create('Hi', 'Something is wrong here', null, 'normal')$$, 'P0001', null, 'short subject refused');
select throws_ok($$select public.lms_teach_ticket_create('Upload fails', 'Something is wrong here', gen_random_uuid(), 'normal')$$, 'P0002', null, 'unknown course refused');
select throws_ok($$select public.lms_teach_ticket_create('Upload fails', 'Something is wrong here', null, 'urgent')$$, 'P0001', null, 'unknown priority refused');
insert into ids values ('t', public.lms_teach_ticket_create('Upload fails on lesson 3', 'The file upload stops at 90 percent.', null, 'high'));
select is((select count(*)::int from public.lms_teach_ticket_list()), 1, 'creator sees own ticket');
select throws_ok($$select public.lms_admin_ticket_list('open', null)$$, '42501', null, 'creator has no support desk');

set local request.jwt.claims = '{"sub":"d0330000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.lms_teach_ticket_list()), 0, 'other creator sees none');
select throws_ok($$select public.lms_ticket_detail((select v from ids where k = 't'))$$, 'P0002', null, 'other creator cannot open it');
select throws_ok($$select public.lms_teach_ticket_reply((select v from ids where k = 't'), 'me too')$$, 'P0002', null, 'other creator cannot reply');
select throws_ok($$select count(*) from public.lms_support_tickets$$, '42501', null, 'no direct table read');

set local request.jwt.claims = '{"sub":"d0330000-0000-4000-8000-00000000000c","role":"authenticated"}';
select ok(exists (select 1 from public.lms_admin_ticket_list('open', 'lesson 3') where id = (select v from ids where k = 't')), 'desk sees the open ticket');
select is(public.lms_ticket_detail((select v from ids where k = 't'))->>'creator_name', 'Ticket creator A', 'desk opens it');
select public.lms_admin_ticket_reply((select v from ids where k = 't'), 'Try a smaller file while we look.');
select is(public.lms_ticket_detail((select v from ids where k = 't'))->>'status', 'in_progress', 'answer moves it to in progress');
select is(public.lms_ticket_detail((select v from ids where k = 't'))->>'assigned_name', 'Desk agent C', 'and assigns it to the agent');
select public.lms_admin_ticket_set((select v from ids where k = 't'), 'resolved', null, false);
select throws_ok($$select public.lms_teach_ticket_create('My own ticket', 'Desk agents are not creators', null, 'normal')$$, '42501', null, 'desk agent without the help menu cannot raise tickets');

set local request.jwt.claims = '{"sub":"d0330000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is(jsonb_array_length(public.lms_ticket_detail((select v from ids where k = 't'))->'messages'), 1, 'creator sees the answer');
select public.lms_teach_ticket_reply((select v from ids where k = 't'), 'Still failing with a small file.');
select is(public.lms_ticket_detail((select v from ids where k = 't'))->>'status', 'open', 'reply on a resolved ticket opens it again');
select public.lms_teach_ticket_close((select v from ids where k = 't'));
select throws_ok($$select public.lms_teach_ticket_reply((select v from ids where k = 't'), 'one more')$$, 'P0001', null, 'closed ticket takes no replies');

set local request.jwt.claims = '{"sub":"d0330000-0000-4000-8000-00000000000c","role":"authenticated"}';
select throws_ok($$select public.lms_admin_audit_list(null, null, null)$$, '42501', null, 'audit log needs its menu');
reset role;
insert into public.staff_nav_grants(user_id, nav_key) values ('d0330000-0000-4000-8000-00000000000c','lms-admin-audit');
set local role authenticated;
select is((select count(*)::int from public.lms_admin_audit_list(null, 'support', null) where entity_id = (select v from ids where k = 't')::text), 5,
  'support actions are in the audit log');
select throws_ok($$select public.lms_admin_audit_list(null, 'bad area!', null)$$, 'P0001', null, 'bad area refused');

select * from finish();
rollback;
