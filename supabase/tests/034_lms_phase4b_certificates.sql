begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(23);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0340000-0000-4000-8000-00000000000a','authenticated','authenticated','lms4b-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0340000-0000-4000-8000-00000000000b','authenticated','authenticated','lms4b-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0340000-0000-4000-8000-00000000000c','authenticated','authenticated','lms4b-c@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0340000-0000-4000-8000-00000000000a','mentor','Signing creator','active'),
  ('d0340000-0000-4000-8000-00000000000b','mentor','Other creator','active'),
  ('d0340000-0000-4000-8000-00000000000c','mentor','Completion admin','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0340000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0340000-0000-4000-8000-00000000000a','lms-teach-certificates'),
  ('d0340000-0000-4000-8000-00000000000b','lms-teach-certificates'),
  ('d0340000-0000-4000-8000-00000000000c','lms-admin-completion'),
  ('d0340000-0000-4000-8000-00000000000c','lms-teach-certificates');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;

-- ── completion rules and template ──
set local request.jwt.claims = '{"sub":"d0340000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_ok($$select public.lms_admin_completion_get()$$, '42501', null, 'creator cannot read completion rules');
select throws_ok($$select public.lms_admin_completion_save('{"complete_at":80}'::jsonb)$$, '42501', null, 'creator cannot save completion rules');

set local request.jwt.claims = '{"sub":"d0340000-0000-4000-8000-00000000000c","role":"authenticated"}';
select ok(public.lms_admin_completion_get() ? 'rules', 'admin reads rules and template');
select throws_ok($$select public.lms_admin_completion_save('{"complete_at":40}'::jsonb)$$, 'P0001', null, 'complete at below 50 refused');
select throws_ok($$select public.lms_admin_completion_save('{"certificate_prefix":"PG-S"}'::jsonb)$$, 'P0001', null, 'bad prefix refused');
select throws_ok($$select public.lms_admin_completion_save('{"access_months":"lots"}'::jsonb)$$, 'P0001', null, 'non-number refused');
select is(public.lms_admin_completion_save('{"complete_at":80,"certificate_prefix":"pgsx","progress_counts":"all"}'::jsonb),
  array['progress_counts','complete_at','certificate_prefix'], 'changes reported');
select is((select certificate_prefix from public.lms_completion_rules where id = 1), 'PGSX', 'prefix upper-cased');
select is((public.lms_admin_completion_get() -> 'rules' ->> 'saved')::boolean, true, 'rules now saved');
select throws_ok($$select public.lms_admin_certificate_template_save('{"title":"  "}'::jsonb)$$, 'P0001', null, 'empty title refused');
select is(public.lms_admin_certificate_template_save('{"course_line":"for finishing {course}"}'::jsonb), array['course_line'], 'template change reported');

-- ── signatures ──
set local request.jwt.claims = '{"sub":"d0340000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_ok($$select public.lms_teach_signature_add('d0340000-0000-4000-8000-00000000000b/11111111-1111-4111-8111-111111111111.png', 1000)$$,
  'P0001', null, 'someone else''s path refused');
select throws_ok($$select public.lms_teach_signature_add('d0340000-0000-4000-8000-00000000000a/11111111-1111-4111-8111-111111111111.png', 300000)$$,
  'P0001', null, 'over 250 KB refused');
insert into ids values ('s1', public.lms_teach_signature_add('d0340000-0000-4000-8000-00000000000a/11111111-1111-4111-8111-111111111111.png', 9000));
insert into ids values ('s2', public.lms_teach_signature_add('d0340000-0000-4000-8000-00000000000a/22222222-2222-4222-8222-222222222222.png', 9000));
select is((select status from public.lms_teach_signature_history() where id = (select v from ids where k = 's1')), 'replaced', 'newer upload replaces the waiting one');
select is(public.lms_teach_signature_overview() -> 'latest' ->> 'status', 'pending', 'latest is waiting');
select throws_ok($$select public.lms_admin_signature_list('pending')$$, '42501', null, 'creator cannot list approvals');

set local request.jwt.claims = '{"sub":"d0340000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.lms_teach_signature_history()), 0, 'other creator sees none of it');

set local request.jwt.claims = '{"sub":"d0340000-0000-4000-8000-00000000000c","role":"authenticated"}';
select ok(exists (select 1 from public.lms_admin_signature_list('pending') where id = (select v from ids where k = 's2')), 'admin sees the waiting signature');
select throws_ok($$select public.lms_admin_signature_decide((select v from ids where k = 's2'), false, 'no')$$, 'P0001', null, 'reject needs a reason');
select public.lms_admin_signature_decide((select v from ids where k = 's2'), true, null);
select throws_ok($$select public.lms_admin_signature_decide((select v from ids where k = 's2'), true, null)$$, 'P0001', null, 'decided only once');
-- the admin's own signature needs someone else
insert into ids values ('s3', public.lms_teach_signature_add('d0340000-0000-4000-8000-00000000000c/33333333-3333-4333-8333-333333333333.png', 9000));
select throws_ok($$select public.lms_admin_signature_decide((select v from ids where k = 's3'), true, null)$$, '42501', null, 'no approving your own signature');

set local request.jwt.claims = '{"sub":"d0340000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is(public.lms_teach_signature_overview() -> 'in_use' ->> 'id', (select v from ids where k = 's2')::text, 'approved signature is in use');
-- a new upload waits, the approved one stays in use
insert into ids values ('s4', public.lms_teach_signature_add('d0340000-0000-4000-8000-00000000000a/44444444-4444-4444-8444-444444444444.webp', 9000));
select is(public.lms_teach_signature_overview() -> 'in_use' ->> 'id', (select v from ids where k = 's2')::text, 'approved one stays in use while a new one waits');

select * from finish();
rollback;
