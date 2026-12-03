begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(33);

-- ── shape ──────────────────────────────────────────────────────────────────
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and tablename like 'lms\_%'),
  27, 'all 27 lms_ tables exist (audit uses admin_audit_logs)'
);
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and tablename like 'lms\_%' and not rowsecurity),
  0, 'every lms_ table has RLS on'
);
select is(
  (select count(*)::int from storage.buckets where id in ('lms-thumbnails', 'lms-resources', 'lms-signatures', 'lms-certificates') and not public),
  4, 'four private LMS buckets'
);
select is((select string_agg(key, ',' order by position) from public.lms_lesson_types), 'article,video,exercise,download', 'lesson types seeded');
select is((select count(*)::int from public.lms_levels), 3, 'levels seeded');
select is((select count(*)::int from public.lms_course_template), 1, 'one course template row');

-- ── no direct browser writes ───────────────────────────────────────────────
select is(has_table_privilege('anon', 'public.lms_categories', 'SELECT'), false, 'anon cannot read categories');
select is(has_table_privilege('authenticated', 'public.lms_categories', 'INSERT'), false, 'authenticated cannot insert categories');
select is(has_table_privilege('authenticated', 'public.lms_course_template', 'UPDATE'), false, 'authenticated cannot update template');
select is(has_table_privilege('authenticated', 'public.lms_courses', 'INSERT'), false, 'no direct course writes (reads go through RLS since Phase 2)');
select is(has_function_privilege('anon', 'public.lms_category_create(text)', 'EXECUTE'), false, 'anon cannot call category create');

-- ── fixtures: Super Admin, ticked mentor, unticked mentor, student ─────────
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0290000-0000-4000-8000-000000000001','authenticated','authenticated','lms-sa@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0290000-0000-4000-8000-000000000002','authenticated','authenticated','lms-m1@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0290000-0000-4000-8000-000000000003','authenticated','authenticated','lms-m2@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0290000-0000-4000-8000-000000000004','authenticated','authenticated','lms-st@example.test','',now(),'{}','{}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0290000-0000-4000-8000-000000000001','super_admin','LMS SA','active'),
  ('d0290000-0000-4000-8000-000000000002','mentor','LMS Mentor ticked','active'),
  ('d0290000-0000-4000-8000-000000000003','mentor','LMS Mentor plain','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id in ('d0290000-0000-4000-8000-000000000001','d0290000-0000-4000-8000-000000000002','d0290000-0000-4000-8000-000000000003');

select throws_ok(
  $$insert into public.staff_nav_grants(user_id, nav_key) values ('d0290000-0000-4000-8000-000000000002','lms-teach-anything')$$,
  '23514', null, 'unknown lms key is rejected by the check'
);

-- Super Admin ticks three LMS menus for mentor 1 (through the real RPC).
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0290000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  public.manage_staff_nav_grants(
    'd0290000-0000-4000-8000-000000000002',
    array['ops-students','lms-admin-categories','lms-teach-courses','lms-teach-help','lms-not-a-menu']
  ), 4, 'Super Admin saves LMS ticks (unknown key dropped)'
);
select is(cardinality(public.lms_my_menus()), 26, 'Super Admin has all 26 LMS menus automatically');
select ok('lms-admin-template' = any(public.lms_my_menus()), 'Super Admin has the template menu without a tick');

-- ── ticked mentor ──────────────────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"d0290000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.lms_my_menus(), array['lms-admin-categories','lms-teach-courses','lms-teach-help'], 'mentor sees exactly the 3 ticked LMS menus');
select ok(not ('lms-admin-template' = any(public.lms_my_menus())), 'mentor without the template tick has no template menu');
select ok(public.lms_category_create('  Study   abroad ') is not null, 'ticked mentor adds a category');
select is((select name from public.lms_categories where name = 'Study abroad'), 'Study abroad', 'name is trimmed and spaces collapsed');
select throws_ok($$select public.lms_category_create('study ABROAD')$$, 'P0001', null, 'duplicate name (any case) is refused');
select throws_ok($$select public.lms_category_create('   ')$$, 'P0001', null, 'blank name is refused');
select lives_ok($$select public.lms_category_create('Visas')$$, 'second category added');
select lives_ok(
  $$select public.lms_category_move((select id from public.lms_categories where name = 'Visas'), 'up')$$,
  'move up'
);
select is(
  (select string_agg(name, ',' order by position) from public.lms_categories where name in ('Study abroad', 'Visas')),
  'Visas,Study abroad', 'move swapped the two positions'
);
select lives_ok(
  $$select public.lms_category_set_hidden((select id from public.lms_categories where name = 'Visas'), true)$$,
  'hide a category'
);
select ok((select is_hidden from public.lms_categories where name = 'Visas'), 'category is hidden');
select throws_ok(
  $$select public.lms_course_template_save('{"min_sections": 3}'::jsonb)$$,
  '42501', null, 'mentor without the template tick cannot save the template'
);
-- Mentors have audit.read, but LMS rows need the LMS audit log tick.
select is((select count(*)::int from public.admin_audit_logs where domain = 'lms'), 0, 'mentor without the LMS audit tick reads no LMS audit rows');

-- ── unticked mentor ────────────────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"d0290000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.lms_category_create('Nope')$$, '42501', null, 'unticked mentor is refused by the database');
select is((select count(*)::int from public.lms_categories), 0, 'unticked mentor reads no categories');

-- ── Super Admin saves the template ─────────────────────────────────────────
set local request.jwt.claims = '{"sub":"d0290000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  public.lms_course_template_save('{"min_sections": 2, "minimum_price": 99, "default_sections": [" Intro ", "", "Wrap-up"]}'::jsonb),
  array['default_sections','min_sections','minimum_price'], 'template save returns the changed fields'
);
select throws_ok(
  $$select public.lms_course_template_save('{"outcomes_min": 6, "outcomes_max": 2}'::jsonb)$$,
  'P0001', null, 'outcomes from > to is refused in words'
);
select ok(
  (select count(*) from public.admin_audit_logs where domain = 'lms' and action like 'lms.%') >= 5,
  'LMS changes are written to admin_audit_logs (domain lms)'
);

reset role;
select * from finish();
rollback;
