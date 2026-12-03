begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(46);

-- ── fixtures: creator A, creator B (both ticked), plain mentor ─────────────
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0300000-0000-4000-8000-00000000000a','authenticated','authenticated','lms2-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0300000-0000-4000-8000-00000000000b','authenticated','authenticated','lms2-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0300000-0000-4000-8000-00000000000c','authenticated','authenticated','lms2-c@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0300000-0000-4000-8000-00000000000a','mentor','Creator A','active'),
  ('d0300000-0000-4000-8000-00000000000b','mentor','Creator B','active'),
  ('d0300000-0000-4000-8000-00000000000c','mentor','Plain mentor','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0300000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0300000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0300000-0000-4000-8000-00000000000b','lms-teach-courses');

select is(has_table_privilege('authenticated', 'public.lms_courses', 'INSERT'), false, 'no direct course inserts');
select is(has_table_privilege('authenticated', 'public.lms_lessons', 'UPDATE'), false, 'no direct lesson updates');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

-- ── creator A builds a course ──────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0300000-0000-4000-8000-00000000000a","role":"authenticated"}';

insert into ids values ('course', public.lms_teach_course_create('  Study in Germany 101 ', null, null));
select ok((select v from ids where k = 'course') is not null, 'creator creates a course');
select is((select status from public.lms_courses where id = (select v from ids where k = 'course')), 'draft', 'new course is a draft');
select is((select slug from public.lms_courses where id = (select v from ids where k = 'course')), 'study-in-germany-101', 'slug from title');
select is(
  (select count(*)::int from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id where c.id = (select v from ids where k = 'course')),
  3, 'starts with the template''s 3 default sections'
);
select throws_ok($$select public.lms_teach_course_create('ab', null, null)$$, 'P0001', null, 'title under 3 characters refused');

select is(
  public.lms_teach_course_update((select v from ids where k = 'course'), '{"description":"Learn the steps.","is_free":true,"price":500}'::jsonb),
  array['description','is_free'], 'update returns the changed fields (price was already 0)'
);
select is((select price from public.lms_courses where id = (select v from ids where k = 'course')), 0.00::numeric(10,2), 'free course forces price 0');
select throws_ok(
  $$select public.lms_teach_course_update((select v from ids where k = 'course'), '{"access_type":"fixed"}'::jsonb)$$,
  'P0001', null, 'fixed access needs months'
);
select lives_ok(
  $$select public.lms_teach_course_update((select v from ids where k = 'course'), '{"access_type":"fixed","access_months":6}'::jsonb)$$,
  'fixed access with months'
);
select throws_ok(
  $$select public.lms_teach_course_update((select v from ids where k = 'course'), '{"creator_id":"d0300000-0000-4000-8000-00000000000b"}'::jsonb)$$,
  'P0001', null, 'creator_id cannot be changed'
);
select throws_ok(
  $$select public.lms_teach_course_update((select v from ids where k = 'course'), '{"slug":"Bad Slug!"}'::jsonb)$$,
  'P0001', null, 'bad slug refused'
);

-- outcomes
insert into ids values ('o1', public.lms_teach_outcome_add((select v from ids where k = 'course'), 'Pick a university'));
insert into ids values ('o2', public.lms_teach_outcome_add((select v from ids where k = 'course'), 'Apply for a visa'));
select lives_ok($$select public.lms_teach_outcome_move((select v from ids where k = 'o2'), 'up')$$, 'move outcome up');
select is(
  (select string_agg(outcome_text, ' | ' order by display_order) from public.lms_course_outcomes o
   join public.lms_courses c on c.draft_version_id = o.course_version_id where c.id = (select v from ids where k = 'course')),
  'Apply for a visa | Pick a university', 'outcomes reordered'
);
select lives_ok($$select public.lms_teach_outcome_delete((select v from ids where k = 'o1'))$$, 'delete outcome');

-- sections and lessons
insert into ids select 'sec1', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') and s.display_order = 1;
insert into ids select 'sec2', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') and s.display_order = 2;
insert into ids values ('l1', public.lms_teach_lesson_add((select v from ids where k = 'sec1'), 'article', 'Why Germany'));
insert into ids values ('l2', public.lms_teach_lesson_add((select v from ids where k = 'sec1'), 'exercise', 'Shortlist 5 universities'));
insert into ids values ('l3', public.lms_teach_lesson_add((select v from ids where k = 'sec1'), 'video', 'Campus tour'));
select throws_ok($$select public.lms_teach_lesson_add((select v from ids where k = 'sec1'), 'podcast', 'Nope')$$, 'P0001', null, 'unknown lesson type refused');
select is((select count(*)::int from public.lms_exercises where lesson_id = (select v from ids where k = 'l2')), 1, 'exercise lesson gets an exercise row');
select lives_ok(
  $$select public.lms_teach_lesson_update((select v from ids where k = 'l1'), '{"body":"Free tuition.","is_free_preview":true,"duration_seconds":300}'::jsonb)$$,
  'update article lesson'
);
select ok((select is_free_preview from public.lms_lessons where id = (select v from ids where k = 'l1')), 'free preview saved');
select lives_ok($$select public.lms_teach_exercise_save((select v from ids where k = 'l2'), 'List five.')$$, 'save exercise instructions');
select lives_ok($$select public.lms_teach_exercise_save((select v from ids where k = 'l1'), 'Write two lines on why.')$$, 'an article lesson can have an exercise (as OAS)');
select lives_ok($$select public.lms_teach_lesson_move((select v from ids where k = 'l2'), 'up')$$, 'move lesson up');
select is((select display_order from public.lms_lessons where id = (select v from ids where k = 'l2')), 1, 'lesson moved to first');
select lives_ok(
  $$select public.lms_teach_lesson_update((select v from ids where k = 'l1'), jsonb_build_object('section_id', (select v from ids where k = 'sec2')))$$,
  'move lesson to another section'
);
select is((select section_id from public.lms_lessons where id = (select v from ids where k = 'l1')), (select v from ids where k = 'sec2'), 'lesson is in section 2');

-- files
select throws_ok(
  $$select public.lms_teach_resource_add((select v from ids where k = 'course'), null, false, 'Guide', 'guide.pdf', 'someone-else/x.pdf', 'application/pdf', 1000)$$,
  'P0001', null, 'path outside the course is refused'
);
select lives_ok(
  $$select public.lms_teach_resource_add((select v from ids where k = 'course'), (select v from ids where k = 'l2'), true, 'Template', 'shortlist.xlsx',
      (select c.id::text || '/' || c.draft_version_id::text || '/f1-shortlist.xlsx' from public.lms_courses c where c.id = (select v from ids where k = 'course')),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 2048)$$,
  'add an exercise file'
);
select throws_ok(
  $$select public.lms_teach_resource_add((select v from ids where k = 'course'), (select v from ids where k = 'l3'), false, 'Clip', 'clip.pdf',
      (select c.id::text || '/' || c.draft_version_id::text || '/f2-clip.pdf' from public.lms_courses c where c.id = (select v from ids where k = 'course')),
      'application/pdf', 10)$$,
  'P0001', null, 'no lesson files on a video lesson'
);
select lives_ok(
  $$select public.lms_teach_lesson_update((select v from ids where k = 'l2'), '{"lesson_type":"article"}'::jsonb)$$,
  'type change keeps the exercise and its files'
);
select is((select count(*)::int from public.lms_resources r join public.lms_exercises e on e.id = r.exercise_id
  where e.lesson_id = (select v from ids where k = 'l2') and not r.is_deleted), 1, 'exercise file kept after the type change');
-- exercise on a video lesson: save it first, then attach
select throws_like(
  $$select public.lms_teach_resource_add((select v from ids where k = 'course'), (select v from ids where k = 'l3'), true, 'Brief', 'brief.pdf',
      (select c.id::text || '/' || c.draft_version_id::text || '/f3-brief.pdf' from public.lms_courses c where c.id = (select v from ids where k = 'course')),
      'application/pdf', 10)$$,
  '%save the exercise first%', 'exercise file needs a saved exercise'
);
select lives_ok($$select public.lms_teach_exercise_save((select v from ids where k = 'l3'), 'Note three things you saw.')$$, 'video lesson exercise saved');
select lives_ok(
  $$select public.lms_teach_resource_add((select v from ids where k = 'course'), (select v from ids where k = 'l3'), true, 'Brief', 'brief.pdf',
      (select c.id::text || '/' || c.draft_version_id::text || '/f3-brief.pdf' from public.lms_courses c where c.id = (select v from ids where k = 'course')),
      'application/pdf', 10)$$,
  'exercise file on a video lesson'
);
select is(public.lms_teach_exercise_save((select v from ids where k = 'l3'), '  '),
  array[(select c.id::text || '/' || c.draft_version_id::text || '/f3-brief.pdf' from public.lms_courses c where c.id = (select v from ids where k = 'course'))],
  'saving it empty removes the exercise and hands back its file');
select is((select count(*)::int from public.lms_exercises where lesson_id = (select v from ids where k = 'l3')), 0, 'exercise removed');

-- ── creator B cannot see or touch A's course ───────────────────────────────
set local request.jwt.claims = '{"sub":"d0300000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.lms_courses where id = (select v from ids where k = 'course')), 0, 'creator B cannot see A''s course');
select is((select count(*)::int from public.lms_lessons where id = (select v from ids where k = 'l1')), 0, 'creator B cannot see A''s lessons');
select throws_ok(
  $$select public.lms_teach_course_update((select v from ids where k = 'course'), '{"title":"Hijacked"}'::jsonb)$$,
  'P0002', null, 'creator B cannot edit A''s course'
);
select throws_ok($$select public.lms_teach_lesson_delete((select v from ids where k = 'l1'))$$, 'P0002', null, 'creator B cannot delete A''s lesson');

-- ── plain mentor has no tick ───────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"d0300000-0000-4000-8000-00000000000c","role":"authenticated"}';
select throws_ok($$select public.lms_teach_course_create('Not allowed', null, null)$$, '42501', null, 'no My courses tick → refused');

-- ── back to A: duplicate and discard ───────────────────────────────────────
set local request.jwt.claims = '{"sub":"d0300000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('copy', public.lms_teach_course_duplicate((select v from ids where k = 'course')));
select is(
  (select count(*)::int from public.lms_lessons l join public.lms_courses c on c.draft_version_id = l.course_version_id where c.id = (select v from ids where k = 'copy')),
  3, 'duplicate copies the lessons'
);
select is((select title from public.lms_courses where id = (select v from ids where k = 'copy')), 'Copy of Study in Germany 101', 'duplicate is titled "Copy of"');
select is(
  array_length(public.lms_teach_course_discard((select v from ids where k = 'course')), 1),
  1, 'discard returns the stored files to delete'
);
select is((select count(*)::int from public.lms_courses where id = (select v from ids where k = 'course')), 0, 'discarded course is gone from lists');

reset role;
select is(
  (select count(*)::int from public.admin_audit_logs where domain = 'lms' and actor_id = 'd0300000-0000-4000-8000-00000000000a') >= 10,
  true, 'creator changes are in admin_audit_logs'
);

select * from finish();
rollback;
