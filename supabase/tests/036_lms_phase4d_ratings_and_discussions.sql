begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(47);

-- A: creator · B: another creator · M: ratings moderator (admin) · S1, S2: learners
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0360000-0000-4000-8000-00000000000a','authenticated','authenticated','lms4d-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0360000-0000-4000-8000-00000000000b','authenticated','authenticated','lms4d-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0360000-0000-4000-8000-00000000000c','authenticated','authenticated','lms4d-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0360000-0000-4000-8000-000000000051','authenticated','authenticated','lms4d-s1@example.test','',now(),'{}','{"full_name":"Asha Learner"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0360000-0000-4000-8000-000000000052','authenticated','authenticated','lms4d-s2@example.test','',now(),'{}','{"full_name":"Ravi Learner"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0360000-0000-4000-8000-00000000000a','mentor','Rating creator','active'),
  ('d0360000-0000-4000-8000-00000000000b','mentor','Other creator','active'),
  ('d0360000-0000-4000-8000-00000000000c','mentor','Rating moderator','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0360000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0360000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0360000-0000-4000-8000-00000000000a','lms-teach-ratings'),
  ('d0360000-0000-4000-8000-00000000000a','lms-teach-discussions'),
  ('d0360000-0000-4000-8000-00000000000a','lms-admin-ratings'),
  ('d0360000-0000-4000-8000-00000000000b','lms-teach-ratings'),
  ('d0360000-0000-4000-8000-00000000000b','lms-teach-discussions'),
  ('d0360000-0000-4000-8000-00000000000c','lms-admin-ratings'),
  ('d0360000-0000-4000-8000-00000000000c','lms-admin-overview');
insert into public.profiles(id, full_name) values
  ('d0360000-0000-4000-8000-000000000051', 'Asha Learner'),
  ('d0360000-0000-4000-8000-000000000052', 'Ravi Learner')
  on conflict (id) do update set full_name = excluded.full_name;

update public.lms_course_template set description_min_chars = 0, outcomes_min = 0, outcomes_max = 5,
  who_its_for_required = false, thumbnail_required = false, min_sections = 1, min_lessons = 1, required_lessons = 0,
  free_preview_required = false, exercises_required = false, downloads_required = false,
  free_courses_allowed = true, minimum_price = 0, approval_mode = 'any_approver', review_frequency = 'never'
where id = 1;
insert into public.lms_categories(name, position) values ('LMS4D category', 996);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'cat', id from public.lms_categories where name = 'LMS4D category';
insert into ids select 'lvl', id from public.lms_levels where not is_deleted order by position limit 1;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('course', public.lms_teach_course_create('Ratings test course', (select v from ids where k = 'cat'), (select v from ids where k = 'lvl')));
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"is_free":true}'::jsonb);
insert into ids select 'sec', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') and s.display_order = 1;
insert into ids values ('l1', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Visa basics'));
select public.lms_teach_lesson_update((select v from ids where k = 'l1'), '{"body":"x","is_required":true}'::jsonb);
select public.lms_teach_course_submit((select v from ids where k = 'course'), null);

-- Learners' ratings and a question (the learner pages come later; written as the system)
reset role;
insert into ids select 'r1', gen_random_uuid();
insert into ids select 'r2', gen_random_uuid();
insert into public.lms_course_reviews (id, course_id, student_id, creator_id, rating, review, status) values
  ((select v from ids where k = 'r1'), (select v from ids where k = 'course'), 'd0360000-0000-4000-8000-000000000051', 'd0360000-0000-4000-8000-00000000000a', 5, 'Clear and useful.', 'pending'),
  ((select v from ids where k = 'r2'), (select v from ids where k = 'course'), 'd0360000-0000-4000-8000-000000000052', 'd0360000-0000-4000-8000-00000000000a', 2, 'Too short.', 'pending');
insert into ids select 'q1', gen_random_uuid();
insert into public.lms_discussions (id, course_id, lesson_id, student_id, creator_id, sender_kind, title, body)
select (select v from ids where k = 'q1'), c.id, l.id, 'd0360000-0000-4000-8000-000000000052', c.creator_id, 'student', 'Which visa?', 'Which visa do I need for a summer course?'
from public.lms_courses c join public.lms_lessons l on l.course_version_id = c.current_version_id
where c.id = (select v from ids where k = 'course');

set local role authenticated;

-- ── Ratings: approvals ──
set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((public.lms_admin_rating_counts() ->> 'waiting_ratings')::int, 2, 'two ratings wait');
select is(jsonb_array_length(public.lms_admin_rating_queue('ratings')), 2, 'queue lists both');
select is((public.lms_admin_overview() -> 'tiles' ->> 'ratings')::int, 2, 'overview tile counts ratings waiting');
select throws_ok($$select public.lms_admin_rating_decide('rating', (select v from ids where k = 'r2'), false, 'no')$$, 'P0001', null, 'a rejection needs a reason of 5+ characters');
select lives_ok($$select public.lms_admin_rating_decide('rating', (select v from ids where k = 'r1'), true, null)$$, 'approve S1''s rating');
select lives_ok($$select public.lms_admin_rating_decide('rating', (select v from ids where k = 'r2'), true, null)$$, 'approve S2''s rating');
select throws_ok($$select public.lms_admin_rating_decide('rating', (select v from ids where k = 'r1'), true, null)$$, 'P0002', null, 'cannot decide twice');
select is((public.lms_admin_rating_counts() ->> 'average')::numeric, 3.5, 'average of live ratings');

-- ── Creator side ──
set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is((public.lms_teach_rating_overview() ->> 'count')::int, 2, 'creator sees two live ratings');
select is((public.lms_teach_rating_overview() ->> 'to_reply')::int, 2, 'two without a reply');
select is(jsonb_array_length(public.lms_teach_rating_list('attention', null, 'lowest')), 2, 'attention: both (no reply yet)');
select is((public.lms_teach_rating_list('all', null, 'lowest') -> 0 ->> 'rating')::int, 2, 'lowest first');
select lives_ok($$select public.lms_teach_rating_reply((select v from ids where k = 'r1'), 'Thank you!')$$, 'reply to S1');
select is(public.lms_teach_rating_list('all', null, 'highest') -> 0 -> 'reply' ->> 'status', 'pending', 'reply waits for approval');
-- the OAS board: course cards, needs, paged reviews with search, reply status and sort
select is((public.lms_teach_rating_board_overview() -> 'all' ->> 'count')::int, 2, 'board: two live ratings');
select is((public.lms_teach_rating_board_overview() -> 'needs' ->> 'no_reply')::int, 1, 'board: one without a reply');
select ok(jsonb_array_length(public.lms_teach_rating_board_overview() -> 'courses') >= 1, 'board: a card per course');
select is((public.lms_teach_rating_page('all', null, null, 'replied', null, 1) ->> 'total')::int, 1, 'board: replied filter');
select is((public.lms_teach_rating_page('all', null, null, 'any', 'lowest', 1) -> 'rows' -> 0 ->> 'rating')::int, 2, 'board: lowest first');
select is((public.lms_teach_rating_page('all', null, 'no such words', null, null, 1) ->> 'total')::int, 0, 'board: search');
select throws_ok($$select public.lms_teach_rating_page('everything', null, null, null, null, 1)$$, 'P0001', null, 'board: unknown view refused');
select throws_ok($$select public.lms_teach_rating_report((select v from ids where k = 'r2'), 'bad')$$, 'P0001', null, 'a report needs a reason of 5+ characters');
select lives_ok($$select public.lms_teach_rating_report((select v from ids where k = 'r2'), 'Not about this course.')$$, 'report S2''s rating');
select throws_ok($$select public.lms_teach_rating_report((select v from ids where k = 'r2'), 'Not about this course.')$$, 'P0001', null, 'report only once');
-- A also holds the admin menu, but not for their own reply
select throws_ok($$select public.lms_admin_rating_decide('reply', (select (x ->> 'reply_id')::uuid from jsonb_array_elements(public.lms_admin_rating_queue('replies')) x limit 1), true, null)$$,
  '42501', null, 'nobody approves their own reply');

-- B sees none of A's
set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000b","role":"authenticated"}';
select is((public.lms_teach_rating_overview() ->> 'count')::int, 0, 'other creator: no ratings');
select throws_ok($$select public.lms_teach_rating_reply((select v from ids where k = 'r1'), 'Hi')$$, 'P0002', null, 'other creator cannot reply');
select throws_ok($$select public.lms_admin_rating_counts()$$, '42501', null, 'creator without the admin menu');

-- Moderator: the reply, the report, hide and show
set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000c","role":"authenticated"}';
select is((public.lms_admin_rating_counts() ->> 'reported')::int, 1, 'one report waiting');
select is((public.lms_admin_overview() -> 'tiles' ->> 'ratings')::int, 2, 'overview tile: one reply and one report');
select lives_ok($$select public.lms_admin_rating_decide('reply', (select (x ->> 'reply_id')::uuid from jsonb_array_elements(public.lms_admin_rating_queue('replies')) x limit 1), true, null)$$, 'approve A''s reply');
select lives_ok($$select public.lms_admin_rating_report_decide((select v from ids where k = 'r2'), true)$$, 'hide the reported rating');
reset role;
select is((select status from public.lms_course_reviews where id = (select v from ids where k = 'r2')), 'hidden', 'it is hidden');
set local role authenticated;
select is((public.lms_admin_rating_counts() ->> 'average')::numeric, 5.0, 'hidden ratings stop counting');
select lives_ok($$select public.lms_admin_rating_hide((select v from ids where k = 'r2'), false)$$, 'show it again');
select is(jsonb_array_length(public.lms_admin_rating_list('live', 'Ravi')), 1, 'search by learner');
reset role;
select ok(exists (select 1 from public.admin_audit_logs where domain = 'lms' and action = 'lms.rating.report_hidden'), 'audited');
set local role authenticated;

-- ── Discussions ──
set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is((public.lms_teach_discussion_overview() ->> 'waiting')::int, 1, 'one question waiting');
select is(public.lms_teach_discussion_list('waiting', null, 'visa', 'newest') -> 0 ->> 'lesson_title', 'Visa basics', 'search finds it, with its lesson');
select is((public.lms_teach_discussion_overview() ->> 'students_count')::int, 1, 'overview: one student asking');
select is((public.lms_teach_discussion_board('waiting', null, null, null, 'newest', null, 1) ->> 'total')::int, 1, 'board: one waiting question');
select lives_ok($$select public.lms_teach_discussion_reply((select v from ids where k = 'q1'), 'A student visa.')$$, 'answer it');
select is(public.lms_teach_discussion_board('any', null, null, null, 'newest', 'lesson', 1) -> 'rows' -> 0 -> 'group' ->> 'label', 'Ratings test course · Visa basics', 'board by lesson: boxed by course and lesson');
select is(jsonb_array_length(public.lms_teach_discussion_board('any', null, null, null, 'newest', null, 1) -> 'rows' -> 0 -> 'replies'), 1, 'board shows the reply under the question');
select is(public.lms_teach_discussion_detail((select v from ids where k = 'q1')) ->> 'status', 'answered', 'answered');
select lives_ok($$select public.lms_teach_discussion_close((select v from ids where k = 'q1'), true)$$, 'close it');

set local request.jwt.claims = '{"sub":"d0360000-0000-4000-8000-00000000000b","role":"authenticated"}';
select throws_ok($$select public.lms_teach_discussion_detail((select v from ids where k = 'q1'))$$, 'P0002', null, 'other creator cannot open it');

select * from finish();
rollback;
