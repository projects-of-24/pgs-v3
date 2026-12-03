-- LMS video lessons on VdoCipher.
--
-- The browser uploads the file straight to VdoCipher (our server only asks VdoCipher for
-- upload credentials), the editor polls until VdoCipher says the video is ready, and the
-- player gets a 5-minute OTP from our server. The API secret is server-only (VDOCIPHER_API_SECRET).
--
-- A new draft of a live course shares the live version's videos (same VdoCipher id). A video is
-- removed from VdoCipher only when no lesson in a kept version uses it: removals are queued in
-- private.lms_video_trash and the server deletes them at VdoCipher after each change.

alter table public.lms_lessons
  add column video_id text check (video_id is null or video_id ~ '^[0-9a-zA-Z]{16,64}$'),
  add column video_status text check (video_status is null or video_status in ('uploading', 'processing', 'ready', 'failed')),
  add column video_checked_at timestamptz;
create index lms_lessons_video_idx on public.lms_lessons (video_id) where video_id is not null;

update public.lms_lesson_types set description = 'Video lesson (VdoCipher)' where key = 'video';

-- ───────────────────────── 1. Removal queue ─────────────────────────

create table private.lms_video_trash (
  video_id text primary key,
  queued_at timestamptz not null default now(),
  attempts integer not null default 0
);
revoke all on private.lms_video_trash from public, anon, authenticated;

-- Queues the given VdoCipher ids that no kept lesson uses any more.
create or replace function private.lms_queue_unused_videos(p_ids text[])
returns void language sql security definer set search_path = '' as $$
  insert into private.lms_video_trash (video_id)
  select distinct x from unnest(coalesce(p_ids, '{}'::text[])) as x
  where x is not null
    and not exists (
      select 1 from public.lms_lessons l join public.lms_course_versions v on v.id = l.course_version_id
      where l.video_id = x and not l.is_deleted and not v.is_deleted
    )
  on conflict (video_id) do nothing
$$;
revoke all on function private.lms_queue_unused_videos(text[]) from public;

create or replace function private.lms_lessons_video_gone()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.lms_queue_unused_videos(array[old.video_id]);
  elsif old.video_id is not null and (new.video_id is distinct from old.video_id or (new.is_deleted and not old.is_deleted)) then
    perform private.lms_queue_unused_videos(array[old.video_id]);
  end if;
  return null;
end;
$$;
create trigger lms_lessons_video_gone after update of video_id, is_deleted or delete on public.lms_lessons
  for each row execute function private.lms_lessons_video_gone();

create or replace function private.lms_versions_video_gone()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_deleted and not old.is_deleted then
    perform private.lms_queue_unused_videos(array(
      select l.video_id from public.lms_lessons l where l.course_version_id = new.id and l.video_id is not null
    ));
  end if;
  return null;
end;
$$;
create trigger lms_versions_video_gone after update of is_deleted on public.lms_course_versions
  for each row execute function private.lms_versions_video_gone();

-- A lesson with a video keeps its type until the video is removed.
create or replace function private.lms_lessons_video_type_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.video_id is not null and new.video_id is not null and new.lesson_type_id <> old.lesson_type_id then
    raise exception 'Remove the video before changing the lesson type.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger lms_lessons_video_type_lock before update of lesson_type_id on public.lms_lessons
  for each row execute function private.lms_lessons_video_type_lock();

-- The server takes queued ids, deletes them at VdoCipher and puts back any that failed.
create or replace function public.lms_video_trash_take()
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  ids text[];
begin
  if not private.has_any_lms_menu() then
    raise exception 'You do not have this LMS menu.' using errcode = '42501';
  end if;
  with taken as (
    delete from private.lms_video_trash
    where video_id in (select video_id from private.lms_video_trash order by queued_at limit 50 for update skip locked)
    returning video_id
  )
  select coalesce(array_agg(video_id), '{}') into ids from taken;
  return ids;
end;
$$;

create or replace function public.lms_video_trash_put(p_ids text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_any_lms_menu() then
    raise exception 'You do not have this LMS menu.' using errcode = '42501';
  end if;
  insert into private.lms_video_trash (video_id, attempts)
  select x, 1 from unnest(coalesce(p_ids, '{}'::text[])) as x where x ~ '^[0-9a-zA-Z]{16,64}$'
  on conflict (video_id) do update set attempts = private.lms_video_trash.attempts + 1;
end;
$$;

-- ───────────────────────── 2. Creator: attach, update, remove ─────────────────────────

-- The course of a video lesson the caller may change (checked before asking VdoCipher for an upload).
create or replace function public.lms_teach_video_target(p_lesson uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v uuid;
  v_type text;
begin
  select l.course_version_id, t.key into v, v_type
  from public.lms_lessons l join public.lms_lesson_types t on t.id = l.lesson_type_id
  where l.id = p_lesson and not l.is_deleted;
  if v is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
  if v_type <> 'video' then raise exception 'Only video lessons take a video.' using errcode = 'P0001'; end if;
  return private.lms_teach_check_version(v);
end;
$$;

create or replace function public.lms_teach_video_set(p_lesson uuid, p_video_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
begin
  perform public.lms_teach_video_target(p_lesson);
  if p_video_id is null or p_video_id !~ '^[0-9a-zA-Z]{16,64}$' then
    raise exception 'That video id isn''t valid.' using errcode = 'P0001';
  end if;
  update public.lms_lessons set video_id = p_video_id, video_status = 'uploading', video_checked_at = now()
  where id = p_lesson
  returning title into v_title;
  perform private.lms_audit('video.attached', 'lms_lessons', p_lesson::text, 'Started a video upload for "' || v_title || '"');
end;
$$;

-- Records what VdoCipher says about the lesson's video (only if it is still that video).
create or replace function public.lms_teach_video_mark(p_lesson uuid, p_video_id text, p_status text, p_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lms_teach_video_target(p_lesson);
  if p_status not in ('uploading', 'processing', 'ready', 'failed') then
    raise exception 'Unknown video status.' using errcode = 'P0001';
  end if;
  update public.lms_lessons
     set video_status = p_status, video_checked_at = now(),
         duration_seconds = case
           when p_status = 'ready' and coalesce(p_seconds, 0) > 0 and duration_seconds is null then p_seconds
           else duration_seconds end
   where id = p_lesson and video_id = p_video_id;
end;
$$;

create or replace function public.lms_teach_video_remove(p_lesson uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
begin
  perform public.lms_teach_video_target(p_lesson);
  update public.lms_lessons set video_id = null, video_status = null, video_checked_at = null
  where id = p_lesson and video_id is not null
  returning title into v_title;
  if v_title is not null then
    perform private.lms_audit('video.removed', 'lms_lessons', p_lesson::text, 'Removed the video from "' || v_title || '"');
  end if;
end;
$$;

-- ───────────────────────── 3. Checklist and new drafts know about videos ─────────────────────────

create or replace function private.lms_course_problems(p_course uuid, p_version uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  t public.lms_course_template%rowtype;
  problems text[] := '{}';
  v_category uuid;
  v_level uuid;
  v_thumb text;
  v_description text;
  v_who text;
  v_price numeric;
  v_is_free boolean;
  n_outcomes integer;
  n_sections integer;
  n_lessons integer;
  n_required integer;
  n_files integer;
  n_empty integer;
  n_videos integer;
begin
  select * into t from public.lms_course_template where id = 1;
  select category_id, level_id, thumbnail_path into v_category, v_level, v_thumb from public.lms_courses where id = p_course;
  select description, who_its_for, price, is_free into v_description, v_who, v_price, v_is_free
  from public.lms_course_versions where id = p_version;

  select count(*) into n_outcomes from public.lms_course_outcomes where course_version_id = p_version and not is_deleted;
  select count(distinct l.section_id), count(*), count(*) filter (where l.is_required)
    into n_sections, n_lessons, n_required
  from public.lms_lessons l
  join public.lms_sections s on s.id = l.section_id and not s.is_deleted
  where l.course_version_id = p_version and not l.is_deleted;
  select count(*) into n_files from public.lms_resources where course_version_id = p_version and not is_deleted;

  if v_category is null then problems := problems || 'Choose a category'; end if;
  if v_level is null then problems := problems || 'Choose a level'; end if;
  if t.description_min_chars > 0 and length(btrim(coalesce(v_description, ''))) < t.description_min_chars then
    problems := problems || format('Write a description of at least %s characters', t.description_min_chars);
  end if;
  if n_outcomes < t.outcomes_min or n_outcomes > t.outcomes_max then
    problems := problems || format('Add %s to %s "What you''ll learn" points', t.outcomes_min, t.outcomes_max);
  end if;
  if t.who_its_for_required and btrim(coalesce(v_who, '')) = '' then problems := problems || 'Fill in "Who it''s for"'; end if;
  if t.thumbnail_required and v_thumb is null then problems := problems || 'Add a thumbnail'; end if;
  if n_sections < t.min_sections then
    problems := problems || format('Have at least %s section(s) with lessons', t.min_sections);
  end if;
  if n_lessons < t.min_lessons then problems := problems || format('Have at least %s lesson(s)', t.min_lessons); end if;
  if t.required_lessons > 0 and n_required < t.required_lessons then
    problems := problems || format('Mark at least %s lesson(s) as required', t.required_lessons);
  end if;
  if t.free_preview_required and not exists (
    select 1 from public.lms_lessons where course_version_id = p_version and not is_deleted and is_free_preview
  ) then
    problems := problems || 'Make one lesson a free preview';
  end if;
  if t.exercises_required and not exists (
    select 1 from public.lms_lessons l join public.lms_lesson_types lt on lt.id = l.lesson_type_id
    where l.course_version_id = p_version and not l.is_deleted and lt.key = 'exercise'
  ) then
    problems := problems || 'Add an exercise lesson';
  end if;
  if t.downloads_required and n_files = 0 then problems := problems || 'Add a downloadable file'; end if;

  select count(*) into n_empty
  from public.lms_lessons l
  join public.lms_lesson_types lt on lt.id = l.lesson_type_id
  left join public.lms_exercises e on e.lesson_id = l.id and not e.is_deleted
  where l.course_version_id = p_version and not l.is_deleted
    and (
      (lt.key = 'article' and btrim(coalesce(l.body, '')) = '')
      or (lt.key = 'download' and not exists (
        select 1 from public.lms_resources r where r.lesson_id = l.id and not r.is_deleted
      ))
      or (lt.key = 'exercise' and btrim(coalesce(e.instructions, '')) = '')
    );
  if n_empty > 0 then problems := problems || format('Fill in %s empty lesson(s)', n_empty); end if;

  select count(*) into n_videos
  from public.lms_lessons l join public.lms_lesson_types lt on lt.id = l.lesson_type_id
  where l.course_version_id = p_version and not l.is_deleted and lt.key = 'video'
    and (l.video_id is null or l.video_status is distinct from 'ready');
  if n_videos > 0 then problems := problems || format('Upload a ready video to %s video lesson(s)', n_videos); end if;

  if v_is_free and not t.free_courses_allowed then
    problems := problems || 'Free courses aren''t allowed; set a price';
  elsif not v_is_free and v_price < t.minimum_price then
    problems := problems || format('Set a price of at least ₹%s', t.minimum_price);
  end if;
  return problems;
end;
$$;


-- New drafts share the live version's videos.
create or replace function public.lms_teach_course_new_draft(p_course uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_live uuid;
  v_draft uuid;
  v_title text;
  new_version uuid;
  sec record;
  new_section uuid;
  les record;
  new_lesson uuid;
  old_exercise uuid;
  new_exercise uuid;
begin
  perform private.lms_require_menu('lms-teach-courses');
  select status, current_version_id, draft_version_id, title into v_status, v_live, v_draft, v_title
  from public.lms_courses where id = p_course and creator_id = auth.uid() and not is_deleted for update;
  if not found then raise exception 'That course no longer exists.' using errcode = 'P0002'; end if;
  if v_status = 'archived' then raise exception 'This course is archived, so it can''t be changed.' using errcode = 'P0001'; end if;
  if v_draft is not null then raise exception 'This course already has a draft.' using errcode = 'P0001'; end if;
  if v_live is null then raise exception 'This course isn''t live yet.' using errcode = 'P0001'; end if;

  insert into public.lms_course_versions (course_id, version_no, based_on_id, title, description, who_its_for, price, is_free)
  select p_course, (select max(version_no) + 1 from public.lms_course_versions where course_id = p_course),
         v.id, v.title, v.description, v.who_its_for, v.price, v.is_free
  from public.lms_course_versions v where v.id = v_live
  returning id into new_version;

  insert into public.lms_course_outcomes (course_version_id, outcome_text, display_order)
  select new_version, o.outcome_text, o.display_order
  from public.lms_course_outcomes o where o.course_version_id = v_live and not o.is_deleted;

  insert into public.lms_resources (course_version_id, resource_type, title, file_name, storage_path, mime_type, size_bytes, display_order)
  select new_version, 'course', r.title, r.file_name, r.storage_path, r.mime_type, r.size_bytes, r.display_order
  from public.lms_resources r where r.course_version_id = v_live and r.resource_type = 'course' and not r.is_deleted;

  for sec in
    select s.id, s.title, s.description, s.display_order from public.lms_sections s
    where s.course_version_id = v_live and not s.is_deleted order by s.display_order
  loop
    insert into public.lms_sections (course_version_id, title, description, display_order)
    values (new_version, sec.title, sec.description, sec.display_order)
    returning id into new_section;
    for les in
      select l.* from public.lms_lessons l where l.section_id = sec.id and not l.is_deleted order by l.display_order
    loop
      insert into public.lms_lessons (section_id, course_version_id, lesson_type_id, title, body, duration_seconds,
                                      is_required, is_free_preview, display_order, video_id, video_status, video_checked_at)
      values (new_section, new_version, les.lesson_type_id, les.title, les.body, les.duration_seconds,
              les.is_required, les.is_free_preview, les.display_order, les.video_id, les.video_status, les.video_checked_at)
      returning id into new_lesson;

      insert into public.lms_resources (course_version_id, lesson_id, resource_type, title, file_name, storage_path, mime_type, size_bytes, display_order)
      select new_version, new_lesson, 'lesson', r.title, r.file_name, r.storage_path, r.mime_type, r.size_bytes, r.display_order
      from public.lms_resources r where r.lesson_id = les.id and r.resource_type = 'lesson' and not r.is_deleted;

      old_exercise := null;
      new_exercise := null;
      select e.id into old_exercise from public.lms_exercises e where e.lesson_id = les.id and not e.is_deleted;
      if old_exercise is not null then
        insert into public.lms_exercises (lesson_id, course_version_id, instructions)
        select new_lesson, new_version, e.instructions from public.lms_exercises e where e.id = old_exercise
        returning id into new_exercise;
        insert into public.lms_resources (course_version_id, exercise_id, resource_type, title, file_name, storage_path, mime_type, size_bytes, display_order)
        select new_version, new_exercise, 'exercise', r.title, r.file_name, r.storage_path, r.mime_type, r.size_bytes, r.display_order
        from public.lms_resources r where r.exercise_id = old_exercise and not r.is_deleted;
      end if;
    end loop;
  end loop;

  update public.lms_courses set draft_version_id = new_version where id = p_course;
  perform private.lms_audit('course.draft_started', 'lms_courses', p_course::text, 'Started a new draft of "' || v_title || '"');
  return new_version;
end;
$$;


do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_video_trash_take()',
    'public.lms_video_trash_put(text[])',
    'public.lms_teach_video_target(uuid)',
    'public.lms_teach_video_set(uuid, text)',
    'public.lms_teach_video_mark(uuid, text, text, integer)',
    'public.lms_teach_video_remove(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
