begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(62);

-- ── fixtures ──────────────────────────────────────────────────────────────
-- A: creator · R: reviewer (Review queue) · M: course manager + access · S: student
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0310000-0000-4000-8000-00000000000a','authenticated','authenticated','lms3-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0310000-0000-4000-8000-00000000000e','authenticated','authenticated','lms3-r@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0310000-0000-4000-8000-00000000000f','authenticated','authenticated','lms3-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0310000-0000-4000-8000-000000000051','authenticated','authenticated','lms3-student@example.test','',now(),'{}','{"full_name":"Lms Student"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0310000-0000-4000-8000-00000000000a','mentor','Creator A3','active'),
  ('d0310000-0000-4000-8000-00000000000e','mentor','Reviewer R3','active'),
  ('d0310000-0000-4000-8000-00000000000f','mentor','Manager M3','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0310000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0310000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0310000-0000-4000-8000-00000000000a','lms-admin-review'),
  ('d0310000-0000-4000-8000-00000000000e','lms-admin-review'),
  ('d0310000-0000-4000-8000-00000000000f','lms-admin-courses'),
  ('d0310000-0000-4000-8000-00000000000f','lms-admin-access'),
  ('d0310000-0000-4000-8000-00000000000f','lms-admin-learners'),
  ('d0310000-0000-4000-8000-00000000000f','lms-admin-creators');
insert into public.profiles(id, full_name) values ('d0310000-0000-4000-8000-000000000051', 'Lms Student')
  on conflict (id) do update set full_name = excluded.full_name;
select private.issue_student_pgs_code('d0310000-0000-4000-8000-000000000051');
select ok((select pgs_code from public.profiles where id = 'd0310000-0000-4000-8000-000000000051') is not null, 'student has a PGS code');

-- Lenient template so a small course passes; first publish needs review.
update public.lms_course_template set description_min_chars = 10, outcomes_min = 1, outcomes_max = 5,
  who_its_for_required = false, thumbnail_required = false, min_sections = 1, min_lessons = 1, required_lessons = 0,
  free_preview_required = false, exercises_required = false, downloads_required = false,
  free_courses_allowed = false, minimum_price = 100, approval_mode = 'any_approver', review_frequency = 'first_publish_only'
where id = 1;
insert into public.lms_categories(name, position) values ('LMS3 test category', 999);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'cat', id from public.lms_categories where name = 'LMS3 test category';
insert into ids select 'lvl', id from public.lms_levels where not is_deleted order by position limit 1;

-- ── creator builds and submits ─────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-00000000000a","role":"authenticated"}';

insert into ids values ('course', public.lms_teach_course_create('Visa interview prep', (select v from ids where k = 'cat'), (select v from ids where k = 'lvl')));
insert into ids select 'sec', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') and s.display_order = 1;

select throws_like($$select public.lms_teach_course_submit((select v from ids where k = 'course'), null)$$,
  'Not ready yet:%', 'empty course is not ready');

insert into ids values ('l1', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Common questions'));
select public.lms_teach_lesson_update((select v from ids where k = 'l1'), '{"body":"Why this university?"}'::jsonb);
select public.lms_teach_outcome_add((select v from ids where k = 'course'), 'Answer with confidence');
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"description":"Prepare for the visa interview.","price":50}'::jsonb);
select throws_like($$select public.lms_teach_course_submit((select v from ids where k = 'course'), null)$$,
  '%price of at least%', 'price under the template minimum is refused');
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"price":499}'::jsonb);

select is(public.lms_teach_course_submit((select v from ids where k = 'course'), 'First version'), 'pending_review', 'first publish goes to review');
select is((select status from public.lms_courses where id = (select v from ids where k = 'course')), 'pending_review', 'course waits for review');
select throws_ok($$select public.lms_teach_lesson_update((select v from ids where k = 'l1'), '{"title":"x2"}'::jsonb)$$,
  'P0001', null, 'no edits while waiting');
select lives_ok($$select public.lms_teach_course_withdraw((select v from ids where k = 'course'))$$, 'creator withdraws');
select is((select status from public.lms_courses where id = (select v from ids where k = 'course')), 'draft', 'back to draft');
select is(public.lms_teach_course_submit((select v from ids where k = 'course'), null), 'pending_review', 'submits again');
insert into ids select 'review', id from public.lms_review_queue where course_id = (select v from ids where k = 'course') and status = 'waiting';
select ok((select v from ids where k = 'review') is not null, 'review row is waiting');

-- creator also has the Review queue tick, but may not review their own course
select throws_like($$select public.lms_review_approve((select v from ids where k = 'review'), null)$$,
  '%your own course%', 'no self-review');

-- ── reviewer asks for changes, then approves ───────────────────────────────
set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from public.lms_admin_review_list('open') where course_id = (select v from ids where k = 'course')), 1, 'reviewer sees it in the queue');
select is((public.lms_admin_review_detail((select v from ids where k = 'review')) ->> 'creator_name'), 'Creator A3', 'review detail names the creator');
select lives_ok($$select public.lms_review_claim((select v from ids where k = 'review'))$$, 'reviewer claims');
select is((select status from public.lms_review_queue where id = (select v from ids where k = 'review')), 'in_review', 'claimed');
select throws_ok($$select public.lms_review_request_changes((select v from ids where k = 'review'), 'no')$$, 'P0001', null, 'changes need a real note');
select lives_ok($$select public.lms_review_request_changes((select v from ids where k = 'review'), 'Add a lesson on documents.')$$, 'reviewer asks for changes');
select is((select status from public.lms_courses where id = (select v from ids where k = 'course')), 'changes_requested', 'course shows changes requested');

set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is((select note from public.lms_review_queue where id = (select v from ids where k = 'review')), 'Add a lesson on documents.', 'creator reads the reviewer note');
select lives_ok($$select public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Documents to bring')$$, 'creator can edit again');
select public.lms_teach_lesson_update(l.id, '{"body":"Passport, I-20, bank letter."}'::jsonb)
  from public.lms_lessons l where l.title = 'Documents to bring' and l.course_version_id = (select draft_version_id from public.lms_courses where id = (select v from ids where k = 'course'));
select is(public.lms_teach_course_submit((select v from ids where k = 'course'), 'Added documents'), 'pending_review', 'resubmits');
-- Review history (as OAS): every step so far. One test transaction gives them all the same time, so count rather than order.
select is((select count(*)::int from public.lms_course_review_history((select v from ids where k = 'course'))), 6, 'creator sees every review step');
select is((select who || ': ' || note from public.lms_course_review_history((select v from ids where k = 'course')) where action = 'changes_requested'),
  'Reviewer R3: Add a lesson on documents.', 'history names the reviewer and their note');
delete from ids where k = 'review';
insert into ids select 'review', id from public.lms_review_queue where course_id = (select v from ids where k = 'course') and status = 'waiting';

set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-00000000000e","role":"authenticated"}';
select lives_ok($$select public.lms_review_approve((select v from ids where k = 'review'), 'Looks good')$$, 'reviewer approves');
select is((select status from public.lms_courses where id = (select v from ids where k = 'course')), 'published', 'course is published');
select ok((select current_version_id is not null and draft_version_id is null from public.lms_courses where id = (select v from ids where k = 'course')), 'live version set, no draft');
select ok((select published_at is not null from public.lms_courses where id = (select v from ids where k = 'course')), 'published_at set');

-- ── creator changes the live course: new draft, published without review ──
set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-00000000000a","role":"authenticated"}';
select throws_like($$select public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'x')$$, '%live%', 'live course needs a draft first');
insert into ids values ('v2', public.lms_teach_course_new_draft((select v from ids where k = 'course')));
select is((select version_no from public.lms_course_versions where id = (select v from ids where k = 'v2')), 2, 'draft is version 2');
select is((select count(*)::int from public.lms_lessons where course_version_id = (select v from ids where k = 'v2')), 2, 'draft copies the lessons');
select is((select status from public.lms_courses where id = (select v from ids where k = 'course')), 'published', 'course stays live while drafting');
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"price":599}'::jsonb);
select is((select price from public.lms_courses where id = (select v from ids where k = 'course')), 499.00::numeric(10,2), 'live price unchanged until publish');
select is(public.lms_teach_course_submit((select v from ids where k = 'course'), null), 'published', 'later changes publish without review');
select is((select price from public.lms_courses where id = (select v from ids where k = 'course')), 599.00::numeric(10,2), 'live price updated');
select is((select status from public.lms_course_versions where version_no = 1 and course_id = (select v from ids where k = 'course')), 'superseded', 'old version superseded');

-- draft discard keeps the live version
select public.lms_teach_course_new_draft((select v from ids where k = 'course'));
select lives_ok($$select public.lms_teach_draft_discard((select v from ids where k = 'course'))$$, 'discard draft changes');
select ok((select draft_version_id is null and status = 'published' from public.lms_courses where id = (select v from ids where k = 'course')), 'live course untouched');

-- creator cannot manage courses or give access
select throws_ok($$select public.lms_admin_course_archive((select v from ids where k = 'course'), 'test')$$, '42501', null, 'creator cannot archive');
select throws_ok($$select * from public.lms_admin_student_search('Lms')$$, '42501', null, 'creator cannot search students');

-- ── manager: give access, list, archive, restore ──────────────────────────
set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from public.lms_admin_student_search('lms3-student')), 1, 'student found by email');
select is((select count(*)::int from public.lms_admin_student_search('Manager M3')), 0, 'staff are not students');
select ok((select count(*)::int from public.lms_admin_student_search('')) >= 1, 'empty search lists students (picker opens on focus)');
select ok(not exists (select 1 from public.lms_admin_student_search('') where student_id = 'd0310000-0000-4000-8000-00000000000f'), 'empty search still lists no staff');
insert into ids values ('enr', public.lms_admin_access_give('d0310000-0000-4000-8000-000000000051', (select v from ids where k = 'course'), 'Scholarship winner'));
select throws_like($$select public.lms_admin_access_give('d0310000-0000-4000-8000-000000000051', (select v from ids where k = 'course'), 'again')$$,
  '%already has this course%', 'no double access');
select is((select count(*)::int from public.lms_admin_learner_list('lms3-student')), 1, 'student is a learner');
select is((select learners::int from public.lms_admin_course_list('Visa interview prep', 'all')), 1, 'course list counts learners');
select is((public.lms_admin_access_page('lms3-student', 1) ->> 'total')::int, 1, 'access list finds the given course');
select is(public.lms_admin_access_page('lms3-student', 1) -> 'rows' -> 0 ->> 'source', 'given', 'access list shows how');
select is((public.lms_admin_access_page('lms3-student', 1) -> 'rows' -> 0 ->> 'started')::boolean, false, 'access list: not started');
select is((public.lms_admin_course_board('Visa interview prep', null, null, null, null, null, null, 1) -> 'rows' -> 0 ->> 'students')::int, 1, 'board counts students');
select is((public.lms_admin_course_board('Lms Student', null, null, null, null, null, null, 1) ->> 'total')::int, 1, 'board finds a course by its student');
select is((public.lms_admin_course_board('Visa interview prep', 'free', null, null, null, null, null, 1) ->> 'total')::int, 0, 'board price filter');
select ok((public.lms_admin_course_board(null, null, null, null, null, null, 'title', 1) -> 'overview' ->> 'teachers')::int >= 1, 'board overview counts teachers');
select is((public.lms_admin_course_learning((select v from ids where k = 'course'), null) ->> 'students')::int, 1, 'details: students');
select throws_ok($$select public.lms_admin_course_board(null, 'gold', null, null, null, null, null, 1)$$, 'P0001', null, 'board: unknown filter refused');
select is((select published::int from public.lms_admin_creator_list() where user_id = 'd0310000-0000-4000-8000-00000000000a'), 1, 'creator list counts published');
select lives_ok($$select public.lms_admin_access_remove((select v from ids where k = 'enr'), 'Given by mistake')$$, 'remove given access');
select lives_ok($$select public.lms_admin_course_archive((select v from ids where k = 'course'), 'Out of date')$$, 'archive');
select throws_like($$select public.lms_admin_access_give('d0310000-0000-4000-8000-000000000051', (select v from ids where k = 'course'), 'try')$$,
  '%Only published%', 'archived course cannot be given');
select is(public.lms_admin_course_restore((select v from ids where k = 'course')), 'published', 'restore goes back to published');

reset role;
select ok(
  (select count(*) from public.admin_audit_logs where domain = 'lms' and action in ('lms.course.published', 'lms.access.given', 'lms.course.archived')) >= 3,
  'publish, access and archive are audited'
);

set local request.jwt.claims = '{"sub":"d0310000-0000-4000-8000-000000000051","role":"authenticated"}';
select throws_ok(format('select * from public.lms_course_review_history(%L)', (select v from ids where k = 'course')), '42501', null, 'a student cannot read review history');
select * from finish();
rollback;
