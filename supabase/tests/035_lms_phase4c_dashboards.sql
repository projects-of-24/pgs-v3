begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(31);

-- A: creator with a live course · B: another creator · O: LMS overview only · S1, S2: students
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0350000-0000-4000-8000-00000000000a','authenticated','authenticated','lms4c-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0350000-0000-4000-8000-00000000000b','authenticated','authenticated','lms4c-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0350000-0000-4000-8000-00000000000c','authenticated','authenticated','lms4c-o@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0350000-0000-4000-8000-000000000051','authenticated','authenticated','lms4c-s1@example.test','',now(),'{}','{"full_name":"Asha Learner"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0350000-0000-4000-8000-000000000052','authenticated','authenticated','lms4c-s2@example.test','',now(),'{}','{"full_name":"Ravi Learner"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0350000-0000-4000-8000-00000000000a','mentor','Dash creator','active'),
  ('d0350000-0000-4000-8000-00000000000b','mentor','Other creator','active'),
  ('d0350000-0000-4000-8000-00000000000c','mentor','Overview reader','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0350000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0350000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0350000-0000-4000-8000-00000000000a','lms-teach-dashboard'),
  ('d0350000-0000-4000-8000-00000000000a','lms-teach-students'),
  ('d0350000-0000-4000-8000-00000000000b','lms-teach-dashboard'),
  ('d0350000-0000-4000-8000-00000000000b','lms-teach-students'),
  ('d0350000-0000-4000-8000-00000000000c','lms-admin-overview');
insert into public.profiles(id, full_name) values
  ('d0350000-0000-4000-8000-000000000051', 'Asha Learner'),
  ('d0350000-0000-4000-8000-000000000052', 'Ravi Learner')
  on conflict (id) do update set full_name = excluded.full_name;
select private.issue_student_pgs_code('d0350000-0000-4000-8000-000000000051');
select private.issue_student_pgs_code('d0350000-0000-4000-8000-000000000052');

update public.lms_course_template set description_min_chars = 0, outcomes_min = 0, outcomes_max = 5,
  who_its_for_required = false, thumbnail_required = false, min_sections = 1, min_lessons = 1, required_lessons = 0,
  free_preview_required = false, exercises_required = false, downloads_required = false,
  free_courses_allowed = true, minimum_price = 0, approval_mode = 'any_approver', review_frequency = 'never'
where id = 1;
update public.lms_completion_rules set progress_counts = 'required', complete_at = 100 where id = 1;
insert into public.lms_categories(name, position) values ('LMS4C dash category', 997);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'cat', id from public.lms_categories where name = 'LMS4C dash category';
insert into ids select 'lvl', id from public.lms_levels where not is_deleted order by position limit 1;

-- A builds and publishes: two required lessons and one optional
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0350000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('course', public.lms_teach_course_create('Dashboard test course', (select v from ids where k = 'cat'), (select v from ids where k = 'lvl')));
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"is_free":true}'::jsonb);
insert into ids select 'sec', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') and s.display_order = 1;
insert into ids values ('l1', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'One'));
insert into ids values ('l2', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Two'));
insert into ids values ('l3', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Bonus'));
select public.lms_teach_lesson_update((select v from ids where k = 'l1'), '{"body":"x","is_required":true}'::jsonb);
select public.lms_teach_lesson_update((select v from ids where k = 'l2'), '{"body":"x","is_required":true}'::jsonb);
select public.lms_teach_lesson_update((select v from ids where k = 'l3'), '{"body":"x","is_required":false}'::jsonb);
select is(public.lms_teach_course_submit((select v from ids where k = 'course'), null), 'published', 'course published');

-- learners and their progress (written as the system; the learner pages come later)
reset role;
insert into public.lms_enrolments (student_id, course_id, course_version_id, creator_id, source, created_at)
select s, c.id, c.current_version_id, c.creator_id, 'given', now() - interval '12 days'
from public.lms_courses c, unnest(array['d0350000-0000-4000-8000-000000000051','d0350000-0000-4000-8000-000000000052']::uuid[]) s
where c.id = (select v from ids where k = 'course');
-- S1: both required lessons done, today
insert into public.lms_lesson_progress (student_id, course_id, lesson_id, status, completed_at, last_viewed_at)
select 'd0350000-0000-4000-8000-000000000051', (select v from ids where k = 'course'), l.id, 'completed', now(), now()
from public.lms_lessons l where l.id in ((select v from ids where k = 'l1'), (select v from ids where k = 'l2'));
-- S2: one required lesson done, 10 days ago; the bonus lesson only started
insert into public.lms_lesson_progress (student_id, course_id, lesson_id, status, completed_at, last_viewed_at) values
  ('d0350000-0000-4000-8000-000000000052', (select v from ids where k = 'course'), (select v from ids where k = 'l1'), 'completed', now() - interval '10 days', now() - interval '10 days'),
  ('d0350000-0000-4000-8000-000000000052', (select v from ids where k = 'course'), (select v from ids where k = 'l3'), 'started', null, now() - interval '10 days');
insert into public.lms_discussions (course_id, student_id, creator_id, sender_kind, title, body)
values ((select v from ids where k = 'course'), 'd0350000-0000-4000-8000-000000000052', 'd0350000-0000-4000-8000-00000000000a', 'student', 'Visa?', 'Which visa do I need?');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0350000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is((public.lms_teach_dashboard() ->> 'learners')::int, 2, 'dashboard: two learners');
select is((public.lms_teach_dashboard() ->> 'completions')::int, 1, 'dashboard: one completion');
select is((public.lms_teach_dashboard() ->> 'questions_waiting')::int, 1, 'dashboard: one question waiting');
select is((public.lms_teach_dashboard() -> 'courses' -> 0 ->> 'learners')::int, 2, 'dashboard: learners per course');

select is((public.lms_teach_students(null, null) -> 'summary' ->> 'average')::int, 75, 'average progress (100 and 50)');
select is((public.lms_teach_students(null, null) -> 'summary' ->> 'at_risk')::int, 1, 'S2 is at risk (no activity for 7+ days)');
select is((public.lms_teach_students(null, null) -> 'summary' ->> 'active_week')::int, 1, 'S1 active this week');
select is((public.lms_teach_students(null, 'Ravi') -> 'rows' -> 0 ->> 'percent')::int, 50, 'S2 at 50% (optional lesson does not count)');
select is((public.lms_teach_students(null, 'Asha') -> 'rows' -> 0 ->> 'status'), 'completed', 'S1 completed');
select is(jsonb_array_length(public.lms_teach_students(null, 'nobody') -> 'rows'), 0, 'search filters learners');

-- My students as OAS: overview, by course, students list
select is((public.lms_teach_students_overview() ->> 'students')::int, 2, 'overview: two students');
select is((public.lms_teach_students_overview() ->> 'at_risk')::int, 1, 'overview: one at risk');
select is((public.lms_teach_students_overview() -> 'joined' ->> 'given')::int, 2, 'overview: both given');
select is(jsonb_array_length(public.lms_teach_students_overview() -> 'weeks'), 8, 'overview: eight weeks');
select is((public.lms_teach_students_courses(1) -> 'rows' -> 0 ->> 'questions')::int, 1, 'by course: one question');
select is(public.lms_teach_students_list(null, null, null, 'name', 1) -> 'rows' -> 0 ->> 'name', 'Asha Learner', 'list: Name A-Z');
select is((public.lms_teach_students_list(null, null, 'free', null, 1) ->> 'total')::int, 0, 'list: joined-by filter');
select is(public.lms_teach_students_list('Ravi', null, null, null, 1) -> 'rows' -> 0 ->> 'next_lesson', 'Two', 'list: next lesson');
select is((public.lms_teach_students_list('Ravi', null, null, null, 1) -> 'rows' -> 0 ->> 'posts')::int, 1, 'list: posts');
select throws_ok($$select public.lms_teach_students_list(null, null, 'stolen', null, 1)$$, 'P0001', null, 'list: unknown filter refused');

-- the rules change progress straight away
reset role;
update public.lms_completion_rules set progress_counts = 'all' where id = 1;
set local role authenticated;
select is((public.lms_teach_students(null, 'Asha') -> 'rows' -> 0 ->> 'percent')::int, 67, 'every lesson counts: S1 at 2 of 3');
reset role;
update public.lms_completion_rules set progress_counts = 'required' where id = 1;
set local role authenticated;

-- B sees none of it
set local request.jwt.claims = '{"sub":"d0350000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((public.lms_teach_dashboard() ->> 'learners')::int, 0, 'other creator: no learners');
select is(jsonb_array_length(public.lms_teach_students(null, null) -> 'rows'), 0, 'other creator: no rows');
select is((public.lms_teach_students_list(null, null, null, null, 1) ->> 'total')::int, 0, 'other creator: no students in the list');
select throws_ok($$select public.lms_teach_students((select v from ids where k = 'course'), null)$$, 'P0002', null, 'other creator cannot pick A''s course');
select throws_ok($$select public.lms_admin_overview()$$, '42501', null, 'creator has no overview');

-- overview: only the tiles your menus allow
set local request.jwt.claims = '{"sub":"d0350000-0000-4000-8000-00000000000c","role":"authenticated"}';
select throws_ok($$select public.lms_teach_dashboard()$$, '42501', null, 'overview reader has no creator dashboard');
select ok((public.lms_admin_overview() -> 'tiles' -> 'reviews') = 'null'::jsonb, 'no review tile without the Review queue menu');
select ok((public.lms_admin_overview() -> 'totals' ->> 'learners')::int >= 2, 'overview counts learners');
select ok((select (x ->> 'learners')::int from jsonb_array_elements(public.lms_admin_overview() -> 'top_courses') x
           where x ->> 'title' = 'Dashboard test course') = 2, 'top courses lists the course with its learners');

select * from finish();
rollback;
