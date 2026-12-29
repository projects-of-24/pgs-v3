-- B6 Loopboard: quick replies. Admins edit the lists; students read only theirs; no direct writes.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','c1100000-0000-4000-8000-000000000001','authenticated','authenticated','lb17-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','c1200000-0000-4000-8000-000000000002','authenticated','authenticated','lb17-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','c1300000-0000-4000-8000-000000000003','authenticated','authenticated','lb17-r@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','c1400000-0000-4000-8000-000000000004','authenticated','authenticated','lb17-a@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','c1900000-0000-4000-8000-000000000009','authenticated','authenticated','lb17-sa@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('c1200000-0000-4000-8000-000000000002','mentor','Mira Mentor'),
('c1300000-0000-4000-8000-000000000003','read_only_staff','Rita Readonly'),
('c1400000-0000-4000-8000-000000000004','admin','Asha Admin'),
('c1900000-0000-4000-8000-000000000009','super_admin','Sana Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'c1900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'c1%';

set local role authenticated;
set local request.jwt.claims = '{"sub":"c1100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select string_agg(distinct kind, ',' order by kind) from public.loopboard_snippets), 'plan_when,plan_where,reply_student', 'student reads only the student and plan lists (B8)');
select throws_ok($$insert into public.loopboard_snippets(kind,body) values ('reply_student','hi')$$, '42501', null, 'no direct writes');
select throws_ok($$select public.loopboard_save_snippets('reply_student', array['x'])$$, 'P0001', 'loopboard_tags_forbidden', 'a student cannot edit the lists');

set local request.jwt.claims = '{"sub":"c1200000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select string_agg(distinct kind, ',' order by kind) from public.loopboard_snippets), 'helper,plan_when,plan_where,reply_staff,reply_student', 'a mentor reads every list');
select throws_ok($$select public.loopboard_save_snippets('reply_staff', array['x'])$$, 'P0001', 'loopboard_tags_forbidden', 'a mentor cannot edit the lists');

set local request.jwt.claims = '{"sub":"c1400000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(public.loopboard_save_snippets('reply_staff', array['  First line ', '', 'Second line']), 2, 'admin saves a list (blank lines dropped, spaces trimmed)');
select is((select string_agg(body, '|' order by sort_order) from public.loopboard_snippets where kind = 'reply_staff'), 'First line|Second line', 'the order is kept');
select throws_ok($$select public.loopboard_save_snippets('reply_staff', array(select 'line ' || g from generate_series(1,13) g))$$, 'P0001', 'loopboard_snippet_invalid', 'at most 12 lines');
select throws_ok($$select public.loopboard_save_snippets('reply_staff', array[repeat('a', 161)])$$, 'P0001', 'loopboard_snippet_invalid', 'each line at most 160 characters');
select throws_ok($$select public.loopboard_save_snippets('reply_staff', array[E'two\nlines'])$$, 'P0001', 'loopboard_snippet_invalid', 'one line each (no line breaks)');
select throws_ok($$select public.loopboard_save_snippets('decline', array['Tonight'])$$, 'P0001', 'loopboard_snippet_invalid', 'unknown list refused');
select is(public.loopboard_save_snippets('helper', '{}'), 0, 'a list can be emptied');
reset role;
select ok(exists (select 1 from public.audit_events where event_type = 'loopboard.snippets.update' and actor_user_id = 'c1400000-0000-4000-8000-000000000004'), 'every save is audited');
select * from finish();
rollback;
