begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(28);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0320000-0000-4000-8000-00000000000a','authenticated','authenticated','lms4-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0320000-0000-4000-8000-00000000000b','authenticated','authenticated','lms4-b@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0320000-0000-4000-8000-00000000000a','mentor','Video creator','active'),
  ('d0320000-0000-4000-8000-00000000000b','mentor','Other creator','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0320000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0320000-0000-4000-8000-00000000000a','lms-teach-courses'),
  ('d0320000-0000-4000-8000-00000000000b','lms-teach-courses');

update public.lms_course_template set description_min_chars = 0, outcomes_min = 0, outcomes_max = 5,
  who_its_for_required = false, thumbnail_required = false, min_sections = 1, min_lessons = 1, required_lessons = 0,
  free_preview_required = false, exercises_required = false, downloads_required = false,
  free_courses_allowed = true, minimum_price = 0, approval_mode = 'any_approver', review_frequency = 'never'
where id = 1;
insert into public.lms_categories(name, position) values ('LMS4 video category', 998);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids select 'cat', id from public.lms_categories where name = 'LMS4 video category';
insert into ids select 'lvl', id from public.lms_levels where not is_deleted order by position limit 1;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0320000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('course', public.lms_teach_course_create('Campus tour videos', (select v from ids where k = 'cat'), (select v from ids where k = 'lvl')));
select public.lms_teach_course_update((select v from ids where k = 'course'), '{"is_free":true}'::jsonb);
insert into ids select 'sec', s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
  where c.id = (select v from ids where k = 'course') and s.display_order = 1;
insert into ids values ('vid', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'video', 'Library tour'));
insert into ids values ('art', public.lms_teach_lesson_add((select v from ids where k = 'sec'), 'article', 'Notes'));
select public.lms_teach_lesson_update((select v from ids where k = 'art'), '{"body":"Read me"}'::jsonb);

select throws_like($$select public.lms_teach_course_submit((select v from ids where k = 'course'), null)$$,
  '%ready video%', 'video lesson without a video blocks publishing');
select throws_like($$select public.lms_teach_video_set((select v from ids where k = 'art'), 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', (select v from ids where k = 'course')::text || '/' || (select v from ids where k = 'art')::text || '/clip.mp4', 0)$$,
  '%Only video lessons%', 'articles take no video');
select throws_ok($$select public.lms_teach_video_set((select v from ids where k = 'vid'), 'bad id!', (select v from ids where k = 'course')::text || '/' || (select v from ids where k = 'vid')::text || '/clip.mp4', 0)$$, 'P0001', null, 'bad video id refused');
select throws_like($$select public.lms_teach_video_set((select v from ids where k = 'vid'), 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9', 'someone-else/clip.mp4', 0)$$,
  '%does not belong%', 'source file must sit under this course and lesson');
select lives_ok($$select public.lms_teach_video_set((select v from ids where k = 'vid'), 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', (select v from ids where k = 'course')::text || '/' || (select v from ids where k = 'vid')::text || '/clip.mp4', 0)$$, 'video attached');
select is((select video_status from public.lms_lessons where id = (select v from ids where k = 'vid')), 'processing', 'Processing straight away (VdoCipher imports it)');
select throws_like($$select public.lms_teach_course_submit((select v from ids where k = 'course'), null)$$,
  '%ready video%', 'video still processing blocks publishing');
select throws_like($$select public.lms_teach_lesson_update((select v from ids where k = 'vid'), '{"lesson_type":"article"}'::jsonb)$$,
  '%Remove the video%', 'type locked while a video is attached');

select throws_ok($$select public.lms_video_mark_by_id('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', 'ready', 300)$$, '42501', null, 'a creator cannot mark a video ready');
set local role service_role;
select public.lms_video_mark_by_id('someothervideoid000', 'ready', 300);
set local role authenticated;
select is((select video_status from public.lms_lessons where id = (select v from ids where k = 'vid')), 'processing', 'status for another video id is ignored');
set local role service_role;
select public.lms_video_mark_by_id('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', 'ready', 300);
set local role authenticated;
select is((select video_status from public.lms_lessons where id = (select v from ids where k = 'vid')), 'ready', 'ready');
select is((select duration_seconds from public.lms_lessons where id = (select v from ids where k = 'vid')), 300, 'duration from VdoCipher');

-- another creator cannot touch it
set local request.jwt.claims = '{"sub":"d0320000-0000-4000-8000-00000000000b","role":"authenticated"}';
select throws_ok($$select public.lms_teach_video_remove((select v from ids where k = 'vid'))$$, 'P0002', null, 'other creator cannot remove the video');
select is((select count(*)::int from public.lms_lessons where id = (select v from ids where k = 'vid')), 0, 'other creator cannot read the lesson');
select throws_ok($$select public.lms_video_trash_put(array['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'])$$, '42501', null, 'other creator cannot queue the video for deletion');
select throws_ok($$select public.lms_video_trash_take()$$, '42501', null, 'other creator cannot empty the removal queue');
select throws_ok($$select public.lms_teach_lesson_delete((select v from ids where k = 'vid'))$$, 'P0002', null, 'other creator cannot delete the lesson');
select throws_ok($$select public.lms_teach_course_discard((select v from ids where k = 'course'))$$, 'P0002', null, 'other creator cannot delete the course');
insert into ids values ('course_b', public.lms_teach_course_create('Other creator course', (select v from ids where k = 'cat'), (select v from ids where k = 'lvl')));
insert into ids values ('vid_b', public.lms_teach_lesson_add(
  (select s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
   where c.id = (select v from ids where k = 'course_b') order by s.display_order limit 1), 'video', 'Borrowed tour'));
select throws_like($$select public.lms_teach_video_set((select v from ids where k = 'vid_b'), 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', (select v from ids where k = 'course_b')::text || '/' || (select v from ids where k = 'vid_b')::text || '/clip.mp4', 0)$$,
  '%belongs to another course%', 'other creator cannot attach the video to their own lesson');

set local request.jwt.claims = '{"sub":"d0320000-0000-4000-8000-00000000000a","role":"authenticated"}';
select is(public.lms_teach_course_submit((select v from ids where k = 'course'), null), 'published', 'publishes once the video is ready');

-- new draft shares the video; deleting it in the draft keeps it at VdoCipher
select public.lms_teach_course_new_draft((select v from ids where k = 'course'));
insert into ids select 'vid2', l.id from public.lms_lessons l join public.lms_courses c on c.draft_version_id = l.course_version_id
  where c.id = (select v from ids where k = 'course') and l.title = 'Library tour';
select is((select video_id from public.lms_lessons where id = (select v from ids where k = 'vid2')), 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', 'draft shares the live video');
select public.lms_teach_lesson_delete((select v from ids where k = 'vid2'));
set local role service_role;
select is(public.lms_video_trash_take(), '{}'::text[], 'shared video is not queued for removal');
select public.lms_video_trash_put(array['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1']);
select is(public.lms_video_trash_take(), '{}'::text[], 'a video a lesson still uses is never handed out for deletion');
set local role authenticated;

-- replacing the video in a lesson nobody else uses queues the old one
insert into ids values ('vid3', public.lms_teach_lesson_add(
  (select s.id from public.lms_sections s join public.lms_courses c on c.draft_version_id = s.course_version_id
   where c.id = (select v from ids where k = 'course') order by s.display_order limit 1), 'video', 'Dorm tour'));
select public.lms_teach_video_set((select v from ids where k = 'vid3'), 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1', (select v from ids where k = 'course')::text || '/' || (select v from ids where k = 'vid3')::text || '/clip.mp4', 0);
select public.lms_teach_video_set((select v from ids where k = 'vid3'), 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2', (select v from ids where k = 'course')::text || '/' || (select v from ids where k = 'vid3')::text || '/clip.mp4', 0);
set local role service_role;
select is(public.lms_video_trash_take(), array['bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1'], 'replaced video is queued');
select lives_ok($$select public.lms_video_trash_put(array['bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1'])$$, 'failed removals go back');
select public.lms_video_trash_take();
set local role authenticated;

-- discarding the draft queues only the draft's own videos
select public.lms_teach_draft_discard((select v from ids where k = 'course'));
set local role service_role;
select is(public.lms_video_trash_take(), array['bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2'], 'draft discard queues its unshared video only');
set local role authenticated;

select throws_ok($$select public.lms_video_mark_by_id('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', 'ready', 10)$$, '42501', null, 'webhook status function is server-only');
reset role;
select ok(exists (select 1 from public.admin_audit_logs where domain = 'lms' and action = 'lms.video.attached'), 'video changes audited');

select * from finish();
rollback;
