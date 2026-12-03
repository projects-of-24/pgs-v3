-- LMS Phase 3: send for review, review queue, publishing and versions, course management
-- (archive / restore), creators, learners and course access (give / remove a course).
--
-- Rules carried from Phase 1/2: every write is a security definer function that checks the
-- LMS menu tick (private.lms_require_menu) and writes the LMS audit (private.lms_audit).
-- Reads of lists that show people (names, emails) are security definer functions that check
-- the menu too, so no profile or auth table is opened up by policy.
--
-- Versions: a course has at most one live version (current_version_id) and one working draft
-- (draft_version_id). The draft's own status (draft → pending_review → changes_requested /
-- published) drives editing; lms_courses.status is the course's overall state:
--   never published: draft | pending_review | changes_requested
--   published once:  published (a draft of changes may exist beside it) | archived

-- ───────────────────────── 1. Editing follows the draft version's status ─────────────────────────

create or replace function private.lms_teach_editable_version(p_course uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_creator uuid;
  v_status text;
  v_draft uuid;
  v_deleted boolean;
  v_draft_status text;
begin
  perform private.lms_require_menu('lms-teach-courses');
  select creator_id, status, draft_version_id, is_deleted
    into v_creator, v_status, v_draft, v_deleted
  from public.lms_courses where id = p_course;
  if not found or v_deleted or v_creator is distinct from auth.uid() then
    raise exception 'That course no longer exists.' using errcode = 'P0002';
  end if;
  if v_status = 'archived' then
    raise exception 'This course is archived, so it can''t be changed.' using errcode = 'P0001';
  end if;
  if v_draft is null then
    raise exception 'This course is live. Start a new draft to change it.' using errcode = 'P0001';
  end if;
  select status into v_draft_status from public.lms_course_versions where id = v_draft;
  if v_draft_status = 'pending_review' then
    raise exception 'This course is waiting for review, so it can''t be changed now.' using errcode = 'P0001';
  end if;
  if v_draft_status not in ('draft', 'changes_requested') then
    raise exception 'This version can''t be changed.' using errcode = 'P0001';
  end if;
  return v_draft;
end;
$$;

-- ───────────────────────── 2. Files shared between versions ─────────────────────────
-- A new draft of a live course points at the same stored files as the live version. A stored
-- object is deleted only when no remaining (not deleted) file row uses it.

create or replace function private.lms_unshared_paths(p_paths text[])
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct p), '{}')
  from unnest(coalesce(p_paths, '{}'::text[])) as p
  where p is not null
    and not exists (select 1 from public.lms_resources r where r.storage_path = p and not r.is_deleted)
$$;
revoke all on function private.lms_unshared_paths(text[]) from public;

create or replace function public.lms_teach_section_delete(p_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  v_title text;
  paths text[];
begin
  select course_version_id, title into v, v_title from public.lms_sections where id = p_id and not is_deleted;
  if v is null then raise exception 'That section no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  select coalesce(array_agg(r.storage_path), '{}') into paths
  from public.lms_resources r
  where r.lesson_id in (select l.id from public.lms_lessons l where l.section_id = p_id)
     or r.exercise_id in (
       select e.id from public.lms_exercises e join public.lms_lessons l on l.id = e.lesson_id where l.section_id = p_id
     );
  delete from public.lms_sections where id = p_id;
  perform private.lms_audit('section.deleted', 'lms_sections', p_id::text, 'Deleted section "' || v_title || '"');
  return private.lms_unshared_paths(paths);
end;
$$;

create or replace function public.lms_teach_lesson_delete(p_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  v_title text;
  paths text[];
begin
  select course_version_id, title into v, v_title from public.lms_lessons where id = p_id and not is_deleted;
  if v is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  select coalesce(array_agg(r.storage_path), '{}') into paths
  from public.lms_resources r
  where r.lesson_id = p_id or r.exercise_id in (select e.id from public.lms_exercises e where e.lesson_id = p_id);
  delete from public.lms_lessons where id = p_id;
  perform private.lms_audit('lesson.deleted', 'lms_lessons', p_id::text, 'Deleted lesson "' || v_title || '"');
  return private.lms_unshared_paths(paths);
end;
$$;

create or replace function public.lms_teach_resource_delete(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  v_path text;
  v_title text;
begin
  select course_version_id, storage_path, title into v, v_path, v_title from public.lms_resources where id = p_id and not is_deleted;
  if v is null then raise exception 'That file no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  delete from public.lms_resources where id = p_id;
  perform private.lms_audit('file.deleted', 'lms_resources', p_id::text, 'Deleted file "' || v_title || '"');
  return (private.lms_unshared_paths(array[v_path]))[1];
end;
$$;

create or replace function public.lms_teach_course_discard(p_course uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
  v_published uuid;
  v_thumb text;
  paths text[];
begin
  perform private.lms_teach_editable_version(p_course);
  select title, current_version_id, thumbnail_path into v_title, v_published, v_thumb
  from public.lms_courses where id = p_course for update;
  if v_published is not null then
    raise exception 'A course that has been published can''t be discarded.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(r.storage_path), '{}') into paths
  from public.lms_resources r join public.lms_course_versions v on v.id = r.course_version_id
  where v.course_id = p_course and not r.is_deleted;
  update public.lms_resources r set is_deleted = true
  from public.lms_course_versions v where v.id = r.course_version_id and v.course_id = p_course;
  update public.lms_review_queue set status = 'withdrawn' where course_id = p_course and status in ('waiting', 'in_review');
  update public.lms_courses set is_deleted = true, thumbnail_path = null where id = p_course;
  update public.lms_course_versions set is_deleted = true, status = 'discarded' where course_id = p_course;
  perform private.lms_audit('course.discarded', 'lms_courses', p_course::text, 'Discarded course "' || v_title || '"');
  paths := private.lms_unshared_paths(paths);
  if v_thumb is not null then
    paths := array_append(paths, 'thumb:' || v_thumb);
  end if;
  return paths;
end;
$$;

-- ───────────────────────── 3. The checklist, on the server ─────────────────────────
-- Same rules as src/features/lms/lms-checklist.ts. Returns what is still missing (empty = ready).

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
  where l.course_version_id = p_version and not l.is_deleted and lt.key = 'video';
  if n_videos > 0 then problems := problems || 'Video lessons can''t be published yet (VdoCipher comes later)'; end if;

  if v_is_free and not t.free_courses_allowed then
    problems := problems || 'Free courses aren''t allowed; set a price';
  elsif not v_is_free and v_price < t.minimum_price then
    problems := problems || format('Set a price of at least ₹%s', t.minimum_price);
  end if;
  return problems;
end;
$$;
revoke all on function private.lms_course_problems(uuid, uuid) from public;

-- ───────────────────────── 4. Publishing ─────────────────────────

create or replace function private.lms_publish_version(p_course uuid, p_version uuid, p_approver uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old uuid;
  v_title text;
  v_no integer;
begin
  select current_version_id into v_old from public.lms_courses where id = p_course for update;
  if v_old is not null and v_old <> p_version then
    update public.lms_course_versions set status = 'superseded' where id = v_old;
  end if;
  update public.lms_course_versions
     set status = 'published', approved_at = now(), approved_by = p_approver
   where id = p_version
  returning title, version_no into v_title, v_no;
  update public.lms_courses c
     set current_version_id = p_version, draft_version_id = null, status = 'published',
         published_at = coalesce(c.published_at, now()),
         title = v.title, description = v.description, who_its_for = v.who_its_for, price = v.price, is_free = v.is_free
    from public.lms_course_versions v
   where c.id = p_course and v.id = p_version;
  perform private.lms_audit('course.published', 'lms_courses', p_course::text,
    format('Published version %s of "%s"', v_no, v_title));
end;
$$;
revoke all on function private.lms_publish_version(uuid, uuid, uuid) from public;

-- ───────────────────────── 5. Creator: submit, withdraw, new draft, discard draft ─────────────────────────

-- Returns 'pending_review' (sent to the review queue) or 'published' (template says no review needed).
create or replace function public.lms_teach_course_submit(p_course uuid, p_note text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_version uuid := private.lms_teach_editable_version(p_course);
  v_published uuid;
  v_title text;
  v_no integer;
  v_frequency text;
  problems text[];
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  review_id uuid;
begin
  if clean_note is not null and length(clean_note) > 2000 then
    raise exception 'Keep the note to 2,000 characters.' using errcode = 'P0001';
  end if;
  problems := private.lms_course_problems(p_course, v_version);
  if array_length(problems, 1) is not null then
    raise exception 'Not ready yet: %.', array_to_string(problems[1:3], '; ')
      || case when array_length(problems, 1) > 3 then format(' (and %s more)', array_length(problems, 1) - 3) else '' end
      using errcode = 'P0001';
  end if;
  select current_version_id into v_published from public.lms_courses where id = p_course for update;
  select title, version_no into v_title, v_no from public.lms_course_versions where id = v_version;
  select review_frequency into v_frequency from public.lms_course_template where id = 1;

  if v_frequency = 'never' or (v_frequency = 'first_publish_only' and v_published is not null) then
    update public.lms_course_versions set submitted_at = now() where id = v_version;
    perform private.lms_publish_version(p_course, v_version, null);
    return 'published';
  end if;

  if exists (select 1 from public.lms_review_queue where course_id = p_course and status in ('waiting', 'in_review')) then
    raise exception 'This course is already waiting for review.' using errcode = 'P0001';
  end if;
  update public.lms_course_versions set status = 'pending_review', submitted_at = now() where id = v_version;
  if v_published is null then
    update public.lms_courses set status = 'pending_review' where id = p_course;
  end if;
  insert into public.lms_review_queue (course_id, course_version_id, submitted_by, note)
  values (p_course, v_version, auth.uid(), clean_note)
  returning id into review_id;
  insert into public.lms_review_history (review_id, actor_id, action, note) values (review_id, auth.uid(), 'submitted', clean_note);
  perform private.lms_audit('course.submitted', 'lms_courses', p_course::text,
    format('Sent version %s of "%s" for review', v_no, v_title));
  return 'pending_review';
end;
$$;

create or replace function public.lms_teach_course_withdraw(p_course uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_draft uuid;
  v_published uuid;
  v_title text;
  review_id uuid;
begin
  perform private.lms_require_menu('lms-teach-courses');
  select draft_version_id, current_version_id, title into v_draft, v_published, v_title
  from public.lms_courses where id = p_course and creator_id = auth.uid() and not is_deleted for update;
  if not found then raise exception 'That course no longer exists.' using errcode = 'P0002'; end if;
  select id into review_id from public.lms_review_queue
  where course_id = p_course and course_version_id = v_draft and status in ('waiting', 'in_review')
  order by submitted_at desc limit 1;
  if review_id is null then
    raise exception 'This course isn''t waiting for review.' using errcode = 'P0001';
  end if;
  update public.lms_review_queue set status = 'withdrawn' where id = review_id;
  insert into public.lms_review_history (review_id, actor_id, action) values (review_id, auth.uid(), 'withdrawn');
  update public.lms_course_versions set status = 'draft' where id = v_draft;
  if v_published is null then
    update public.lms_courses set status = 'draft' where id = p_course;
  end if;
  perform private.lms_audit('course.withdrawn', 'lms_courses', p_course::text, 'Withdrew "' || v_title || '" from review');
end;
$$;

-- Starts a working draft of a live course: a full copy of the live version. Files are shared
-- (same stored objects), so nothing is uploaded twice.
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
                                      is_required, is_free_preview, display_order)
      values (new_section, new_version, les.lesson_type_id, les.title, les.body, les.duration_seconds,
              les.is_required, les.is_free_preview, les.display_order)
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

-- Throws away the draft of a live course (the live version stays). Returns files to delete.
create or replace function public.lms_teach_draft_discard(p_course uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_draft uuid := private.lms_teach_editable_version(p_course);
  v_live uuid;
  v_title text;
  paths text[];
begin
  select current_version_id, title into v_live, v_title from public.lms_courses where id = p_course for update;
  if v_live is null then
    raise exception 'This course has never been published. Use Discard to remove it.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(storage_path), '{}') into paths
  from public.lms_resources where course_version_id = v_draft and not is_deleted;
  update public.lms_resources set is_deleted = true where course_version_id = v_draft;
  update public.lms_course_versions set status = 'discarded', is_deleted = true where id = v_draft;
  update public.lms_courses set draft_version_id = null where id = p_course;
  perform private.lms_audit('course.draft_discarded', 'lms_courses', p_course::text, 'Discarded draft changes of "' || v_title || '"');
  return private.lms_unshared_paths(paths);
end;
$$;

-- ───────────────────────── 6. Review queue ─────────────────────────

-- Who may decide: the Review queue tick; not on one's own course (Super Admin excepted); and
-- with "Super Admin only" in the course template, only Super Admin.
create or replace function private.lms_review_for_decision(p_review uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_creator uuid;
  v_status text;
  v_mode text;
begin
  perform private.lms_require_menu('lms-admin-review');
  select c.creator_id, q.status into v_creator, v_status
  from public.lms_review_queue q join public.lms_courses c on c.id = q.course_id
  where q.id = p_review and not q.is_deleted and not c.is_deleted;
  if not found then raise exception 'That review no longer exists.' using errcode = 'P0002'; end if;
  if v_status not in ('waiting', 'in_review') then
    raise exception 'This review is already closed.' using errcode = 'P0001';
  end if;
  select approval_mode into v_mode from public.lms_course_template where id = 1;
  if v_mode = 'super_admin_only' and not private.lms_is_super_admin() then
    raise exception 'The course template says only Super Admin approves courses.' using errcode = 'P0001';
  end if;
  if v_creator = auth.uid() and not private.lms_is_super_admin() then
    raise exception 'You can''t review your own course.' using errcode = 'P0001';
  end if;
  return p_review;
end;
$$;
revoke all on function private.lms_review_for_decision(uuid) from public;

create or replace function public.lms_review_claim(p_review uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_reviewer uuid;
  v_status text;
  v_course uuid;
begin
  perform private.lms_review_for_decision(p_review);
  select reviewer_id, status, course_id into v_reviewer, v_status, v_course from public.lms_review_queue where id = p_review for update;
  if v_status = 'in_review' and v_reviewer = auth.uid() then return; end if;
  update public.lms_review_queue set status = 'in_review', reviewer_id = auth.uid() where id = p_review;
  insert into public.lms_review_history (review_id, actor_id, action) values (p_review, auth.uid(), 'claimed');
  perform private.lms_audit('review.claimed', 'lms_review_queue', p_review::text, 'Started reviewing course ' || v_course::text);
end;
$$;

create or replace function public.lms_review_approve(p_review uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_course uuid;
  v_version uuid;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.lms_review_for_decision(p_review);
  if clean_note is not null and length(clean_note) > 2000 then
    raise exception 'Keep the note to 2,000 characters.' using errcode = 'P0001';
  end if;
  select course_id, course_version_id into v_course, v_version from public.lms_review_queue where id = p_review for update;
  if (select status from public.lms_course_versions where id = v_version) <> 'pending_review' then
    raise exception 'This version is no longer waiting for review.' using errcode = 'P0001';
  end if;
  update public.lms_review_queue
     set status = 'approved', reviewer_id = auth.uid(), reviewed_at = now(), note = coalesce(clean_note, note)
   where id = p_review;
  insert into public.lms_review_history (review_id, actor_id, action, note) values (p_review, auth.uid(), 'approved', clean_note);
  perform private.lms_publish_version(v_course, v_version, auth.uid());
end;
$$;

create or replace function public.lms_review_request_changes(p_review uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_course uuid;
  v_version uuid;
  v_published uuid;
  clean_note text := btrim(coalesce(p_note, ''));
begin
  perform private.lms_review_for_decision(p_review);
  if length(clean_note) < 5 then
    raise exception 'Tell the creator what to change (at least 5 characters).' using errcode = 'P0001';
  end if;
  if length(clean_note) > 2000 then
    raise exception 'Keep the note to 2,000 characters.' using errcode = 'P0001';
  end if;
  select course_id, course_version_id into v_course, v_version from public.lms_review_queue where id = p_review for update;
  update public.lms_review_queue
     set status = 'changes_requested', reviewer_id = auth.uid(), reviewed_at = now(), note = clean_note
   where id = p_review;
  insert into public.lms_review_history (review_id, actor_id, action, note) values (p_review, auth.uid(), 'changes_requested', clean_note);
  update public.lms_course_versions set status = 'changes_requested' where id = v_version;
  select current_version_id into v_published from public.lms_courses where id = v_course;
  if v_published is null then
    update public.lms_courses set status = 'changes_requested' where id = v_course;
  end if;
  perform private.lms_audit('review.changes_requested', 'lms_review_queue', p_review::text, 'Asked for changes: ' || left(clean_note, 200));
end;
$$;

create or replace function public.lms_admin_review_list(p_view text)
returns table (
  review_id uuid, course_id uuid, course_title text, creator_name text, version_no integer, is_update boolean,
  status text, submitted_at timestamptz, reviewer_name text, reviewed_at timestamptz, note text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-review');
  return query
  select q.id, c.id, v.title, coalesce(nullif(sp.display_name, ''), 'Unknown'), v.version_no, v.version_no > 1,
         q.status, q.submitted_at, nullif(rp.display_name, ''), q.reviewed_at, q.note
  from public.lms_review_queue q
  join public.lms_courses c on c.id = q.course_id and not c.is_deleted
  join public.lms_course_versions v on v.id = q.course_version_id
  left join public.staff_profiles sp on sp.user_id = c.creator_id
  left join public.staff_profiles rp on rp.user_id = q.reviewer_id
  where not q.is_deleted
    and case coalesce(p_view, 'open')
          when 'open' then q.status in ('waiting', 'in_review')
          else q.status in ('approved', 'changes_requested', 'withdrawn')
        end
  order by case when coalesce(p_view, 'open') = 'open' then q.submitted_at end asc,
           coalesce(q.reviewed_at, q.updated_at) desc
  limit 200;
end;
$$;

create or replace function public.lms_admin_review_detail(p_review uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform private.lms_require_menu('lms-admin-review');
  select jsonb_build_object(
    'id', q.id, 'course_id', q.course_id, 'version_id', q.course_version_id, 'version_no', v.version_no,
    'status', q.status, 'note', q.note, 'submitted_at', q.submitted_at, 'reviewed_at', q.reviewed_at,
    'creator_id', c.creator_id, 'creator_name', coalesce(nullif(sp.display_name, ''), 'Unknown'),
    'reviewer_id', q.reviewer_id, 'reviewer_name', nullif(rp.display_name, ''),
    'is_update', v.version_no > 1,
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('action', h.action, 'note', h.note, 'at', h.created_at,
                                          'by', coalesce(nullif(hp.display_name, ''), 'Unknown')) order by h.created_at)
      from public.lms_review_history h left join public.staff_profiles hp on hp.user_id = h.actor_id
      where h.review_id = q.id and not h.is_deleted
    ), '[]'::jsonb)
  ) into result
  from public.lms_review_queue q
  join public.lms_courses c on c.id = q.course_id and not c.is_deleted
  join public.lms_course_versions v on v.id = q.course_version_id
  left join public.staff_profiles sp on sp.user_id = c.creator_id
  left join public.staff_profiles rp on rp.user_id = q.reviewer_id
  where q.id = p_review and not q.is_deleted;
  if result is null then raise exception 'That review no longer exists.' using errcode = 'P0002'; end if;
  return result;
end;
$$;

-- Creators read the review rows of their own courses (to see what the reviewer asked for).
grant select on public.lms_review_queue, public.lms_review_history to authenticated;
create policy "lms review rows for reviewers and the course creator" on public.lms_review_queue
  for select to authenticated using (
    private.has_lms_menu('lms-admin-review')
    or private.has_lms_menu('lms-admin-courses')
    or exists (
      select 1 from public.lms_courses c
      where c.id = course_id and c.creator_id = auth.uid() and private.has_lms_menu('lms-teach-courses')
    )
  );
create policy "lms review history for reviewers" on public.lms_review_history
  for select to authenticated using (private.has_lms_menu('lms-admin-review'));

-- ───────────────────────── 7. Course management ─────────────────────────

create or replace function public.lms_admin_course_list(p_query text, p_status text)
returns table (
  course_id uuid, title text, creator_name text, status text, category text, level text,
  live_version_no integer, draft_status text, learners bigint, updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  perform private.lms_require_menu('lms-admin-courses');
  return query
  select c.id, c.title, coalesce(nullif(sp.display_name, ''), 'Unknown'), c.status, cat.name, lv.name,
         lvv.version_no, dv.status,
         (select count(*) from public.lms_enrolments e where e.course_id = c.id and not e.is_deleted),
         c.updated_at
  from public.lms_courses c
  left join public.staff_profiles sp on sp.user_id = c.creator_id
  left join public.lms_categories cat on cat.id = c.category_id
  left join public.lms_levels lv on lv.id = c.level_id
  left join public.lms_course_versions lvv on lvv.id = c.current_version_id
  left join public.lms_course_versions dv on dv.id = c.draft_version_id
  where not c.is_deleted
    and (p_status is null or p_status in ('', 'all') or c.status = p_status)
    and (q is null or c.title ilike '%' || q || '%' or sp.display_name ilike '%' || q || '%')
  order by c.updated_at desc
  limit 300;
end;
$$;

create or replace function public.lms_admin_course_archive(p_course uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_title text;
  v_draft uuid;
  clean text := btrim(coalesce(p_reason, ''));
begin
  perform private.lms_require_menu('lms-admin-courses');
  if length(clean) < 3 or length(clean) > 500 then
    raise exception 'Give a reason (3 to 500 characters).' using errcode = 'P0001';
  end if;
  select status, title, draft_version_id into v_status, v_title, v_draft
  from public.lms_courses where id = p_course and not is_deleted for update;
  if not found then raise exception 'That course no longer exists.' using errcode = 'P0002'; end if;
  if v_status = 'archived' then raise exception 'This course is already archived.' using errcode = 'P0001'; end if;
  -- An open review is closed; the draft goes back to the creator as a draft.
  update public.lms_review_queue set status = 'withdrawn' where course_id = p_course and status in ('waiting', 'in_review');
  update public.lms_course_versions set status = 'draft' where id = v_draft and status = 'pending_review';
  update public.lms_courses set status = 'archived' where id = p_course;
  perform private.lms_audit('course.archived', 'lms_courses', p_course::text, format('Archived "%s": %s', v_title, clean));
end;
$$;

create or replace function public.lms_admin_course_restore(p_course uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_title text;
  v_live uuid;
  v_next text;
begin
  perform private.lms_require_menu('lms-admin-courses');
  select status, title, current_version_id into v_status, v_title, v_live
  from public.lms_courses where id = p_course and not is_deleted for update;
  if not found then raise exception 'That course no longer exists.' using errcode = 'P0002'; end if;
  if v_status <> 'archived' then raise exception 'This course isn''t archived.' using errcode = 'P0001'; end if;
  v_next := case when v_live is not null then 'published' else 'draft' end;
  update public.lms_courses set status = v_next where id = p_course;
  perform private.lms_audit('course.restored', 'lms_courses', p_course::text, format('Restored "%s" as %s', v_title, v_next));
  return v_next;
end;
$$;

-- ───────────────────────── 8. Creators and learners ─────────────────────────

create or replace function public.lms_admin_creator_list()
returns table (
  user_id uuid, display_name text, email text, staff_status text, has_menu boolean,
  drafts bigint, in_review bigint, published bigint, archived bigint, learners bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-creators');
  return query
  with people as (
    select g.user_id from public.staff_nav_grants g where g.nav_key = 'lms-teach-courses'
    union
    select c.creator_id from public.lms_courses c where not c.is_deleted
  )
  select sp.user_id, coalesce(nullif(sp.display_name, ''), 'Unknown'), u.email::text, sp.status,
         exists (select 1 from public.staff_nav_grants g where g.user_id = sp.user_id and g.nav_key = 'lms-teach-courses'),
         count(c.id) filter (where c.status in ('draft', 'changes_requested')),
         count(c.id) filter (where c.status = 'pending_review'),
         count(c.id) filter (where c.status = 'published'),
         count(c.id) filter (where c.status = 'archived'),
         (select count(*) from public.lms_enrolments e where e.creator_id = sp.user_id and not e.is_deleted)
  from people p
  join public.staff_profiles sp on sp.user_id = p.user_id
  left join auth.users u on u.id = sp.user_id
  left join public.lms_courses c on c.creator_id = sp.user_id and not c.is_deleted
  group by sp.user_id, sp.display_name, u.email, sp.status
  order by lower(coalesce(nullif(sp.display_name, ''), u.email::text));
end;
$$;

create or replace function public.lms_admin_learner_list(p_query text)
returns table (
  student_id uuid, full_name text, pgs_code text, email text, courses bigint, completed bigint, last_enrolled_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  perform private.lms_require_menu('lms-admin-learners');
  return query
  select p.id, p.full_name, p.pgs_code, u.email::text,
         count(e.id), count(e.id) filter (where e.completed_at is not null), max(e.created_at)
  from public.lms_enrolments e
  join public.profiles p on p.id = e.student_id
  left join auth.users u on u.id = p.id
  where not e.is_deleted
    and (q is null or p.full_name ilike '%' || q || '%' or p.pgs_code ilike '%' || q || '%' or u.email ilike '%' || q || '%')
  group by p.id, p.full_name, p.pgs_code, u.email
  order by max(e.created_at) desc
  limit 300;
end;
$$;

-- ───────────────────────── 9. Course access (give / remove) ─────────────────────────

create or replace function public.lms_admin_student_search(p_query text)
returns table (student_id uuid, full_name text, pgs_code text, email text)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := btrim(coalesce(p_query, ''));
begin
  perform private.lms_require_menu('lms-admin-access');
  if length(q) < 2 then return; end if;
  return query
  select p.id, p.full_name, p.pgs_code, u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.pgs_code is not null
    and not exists (select 1 from public.staff_profiles sp where sp.user_id = p.id)
    and (p.full_name ilike '%' || q || '%' or p.pgs_code ilike '%' || q || '%' or u.email ilike '%' || q || '%')
  order by lower(p.full_name)
  limit 20;
end;
$$;

create or replace function public.lms_admin_enrolment_list(p_query text, p_course uuid)
returns table (
  enrolment_id uuid, student_id uuid, full_name text, pgs_code text, email text, course_id uuid, course_title text,
  source text, reason text, given_by_name text, created_at timestamptz, access_ends_at timestamptz, completed_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if not (private.has_lms_menu('lms-admin-access') or private.has_lms_menu('lms-admin-learners')) then
    raise exception 'You do not have this LMS menu.' using errcode = '42501';
  end if;
  return query
  select e.id, p.id, p.full_name, p.pgs_code, u.email::text, c.id, c.title, e.source, e.reason,
         nullif(gp.display_name, ''), e.created_at, e.access_ends_at, e.completed_at
  from public.lms_enrolments e
  join public.profiles p on p.id = e.student_id
  join public.lms_courses c on c.id = e.course_id
  left join auth.users u on u.id = p.id
  left join public.staff_profiles gp on gp.user_id = e.given_by
  where not e.is_deleted
    and (p_course is null or e.course_id = p_course)
    and (q is null or p.full_name ilike '%' || q || '%' or p.pgs_code ilike '%' || q || '%'
         or u.email ilike '%' || q || '%' or c.title ilike '%' || q || '%')
  order by e.created_at desc
  limit 300;
end;
$$;

create or replace function public.lms_admin_access_give(p_student uuid, p_course uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  clean text := btrim(coalesce(p_reason, ''));
  v_status text;
  v_live uuid;
  v_creator uuid;
  v_title text;
  v_access text;
  v_months integer;
  v_name text;
  new_id uuid;
begin
  perform private.lms_require_menu('lms-admin-access');
  if length(clean) < 3 or length(clean) > 500 then
    raise exception 'Give a reason (3 to 500 characters).' using errcode = 'P0001';
  end if;
  select full_name into v_name from public.profiles p
  where p.id = p_student and p.pgs_code is not null
    and not exists (select 1 from public.staff_profiles sp where sp.user_id = p.id);
  if not found then raise exception 'Pick a PGS student from the list.' using errcode = 'P0001'; end if;
  select status, current_version_id, creator_id, title, access_type, access_months
    into v_status, v_live, v_creator, v_title, v_access, v_months
  from public.lms_courses where id = p_course and not is_deleted;
  if not found then raise exception 'That course no longer exists.' using errcode = 'P0002'; end if;
  if v_status <> 'published' or v_live is null then
    raise exception 'Only published courses can be given.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.lms_enrolments where student_id = p_student and course_id = p_course and not is_deleted) then
    raise exception '% already has this course.', coalesce(nullif(v_name, ''), 'This student') using errcode = 'P0001';
  end if;
  insert into public.lms_enrolments (student_id, course_id, course_version_id, creator_id, source, given_by, reason,
                                     price_paid, access_type, access_ends_at)
  values (p_student, p_course, v_live, v_creator, 'given', auth.uid(), clean, 0, v_access,
          case when v_access = 'fixed' then now() + make_interval(months => v_months) end)
  returning id into new_id;
  perform private.lms_audit('access.given', 'lms_enrolments', new_id::text,
    format('Gave "%s" to %s: %s', v_title, coalesce(nullif(v_name, ''), p_student::text), clean));
  return new_id;
end;
$$;

create or replace function public.lms_admin_access_remove(p_enrolment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  clean text := btrim(coalesce(p_reason, ''));
  v_source text;
  v_title text;
  v_name text;
begin
  perform private.lms_require_menu('lms-admin-access');
  if length(clean) < 3 or length(clean) > 500 then
    raise exception 'Give a reason (3 to 500 characters).' using errcode = 'P0001';
  end if;
  select e.source, c.title, p.full_name into v_source, v_title, v_name
  from public.lms_enrolments e
  join public.lms_courses c on c.id = e.course_id
  join public.profiles p on p.id = e.student_id
  where e.id = p_enrolment and not e.is_deleted
  for update of e;
  if not found then raise exception 'That access no longer exists.' using errcode = 'P0002'; end if;
  if v_source <> 'given' then
    raise exception 'Only access given here can be removed here. Paid access is handled with the order.' using errcode = 'P0001';
  end if;
  update public.lms_enrolments set is_deleted = true where id = p_enrolment;
  perform private.lms_audit('access.removed', 'lms_enrolments', p_enrolment::text,
    format('Removed "%s" from %s: %s', v_title, coalesce(nullif(v_name, ''), 'student'), clean));
end;
$$;

-- Published courses to pick from when giving access (title and creator only).
create or replace function public.lms_admin_published_courses()
returns table (course_id uuid, title text, creator_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.has_lms_menu('lms-admin-access') or private.has_lms_menu('lms-admin-learners')) then
    raise exception 'You do not have this LMS menu.' using errcode = '42501';
  end if;
  return query
  select c.id, c.title, coalesce(nullif(sp.display_name, ''), 'Unknown')
  from public.lms_courses c left join public.staff_profiles sp on sp.user_id = c.creator_id
  where not c.is_deleted and c.status = 'published' and c.current_version_id is not null
  order by lower(c.title);
end;
$$;

-- ───────────────────────── 10. Grants ─────────────────────────

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_teach_course_submit(uuid, text)',
    'public.lms_teach_course_withdraw(uuid)',
    'public.lms_teach_course_new_draft(uuid)',
    'public.lms_teach_draft_discard(uuid)',
    'public.lms_review_claim(uuid)',
    'public.lms_review_approve(uuid, text)',
    'public.lms_review_request_changes(uuid, text)',
    'public.lms_admin_review_list(text)',
    'public.lms_admin_review_detail(uuid)',
    'public.lms_admin_course_list(text, text)',
    'public.lms_admin_course_archive(uuid, text)',
    'public.lms_admin_course_restore(uuid)',
    'public.lms_admin_creator_list()',
    'public.lms_admin_learner_list(text)',
    'public.lms_admin_student_search(text)',
    'public.lms_admin_enrolment_list(text, uuid)',
    'public.lms_admin_access_give(uuid, uuid, text)',
    'public.lms_admin_access_remove(uuid, text)',
    'public.lms_admin_published_courses()'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
