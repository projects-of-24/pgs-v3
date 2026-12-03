-- Exercise per lesson, as OAS ("Exercise for this lesson"): every lesson, whatever its type,
-- can carry one exercise (instructions + files). The Exercise lesson type stays: its exercise is
-- the lesson's content. The template's "exercises required" now means every section has at
-- least one lesson with an exercise (OAS courses_checks).

create or replace function public.lms_teach_lesson_update(p_id uuid, p_values jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  editable constant text[] := array['title', 'body', 'duration_seconds', 'is_required', 'is_free_preview', 'lesson_type', 'section_id'];
  v uuid;
  k text;
  cur record;
  cur_type text;
  new_type text;
  new_type_id uuid;
  new_section uuid;
  new_order integer;
  v_title text;
  v_body text;
  v_duration integer;
  v_required boolean;
  v_preview boolean;
begin
  select l.course_version_id, l.section_id, l.title, l.body, l.duration_seconds, l.is_required, l.is_free_preview,
         l.display_order, l.lesson_type_id
    into cur
  from public.lms_lessons l where l.id = p_id and not l.is_deleted;
  if cur.course_version_id is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
  v := cur.course_version_id;
  perform private.lms_teach_check_version(v);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Check what you sent.' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_values) loop
    if not (k = any(editable)) then raise exception 'Unknown field: %', k using errcode = 'P0001'; end if;
  end loop;

  select key into cur_type from public.lms_lesson_types where id = cur.lesson_type_id;
  v_title := cur.title; v_body := cur.body; v_duration := cur.duration_seconds;
  v_required := cur.is_required; v_preview := cur.is_free_preview;
  new_type := cur_type; new_type_id := cur.lesson_type_id; new_section := cur.section_id; new_order := cur.display_order;

  begin
    if p_values ? 'title' then v_title := private.lms_text(p_values ->> 'title', 'lesson title', 1, 120); end if;
    if p_values ? 'body' then
      v_body := nullif(btrim(coalesce(p_values ->> 'body', '')), '');
      if length(v_body) > 50000 then raise exception 'Keep the lesson text to 50,000 characters.' using errcode = 'P0001'; end if;
    end if;
    if p_values ? 'duration_seconds' then
      v_duration := nullif(p_values ->> 'duration_seconds', '')::integer;
      if v_duration is not null and v_duration not between 0 and 86400 then
        raise exception 'Duration must be under 24 hours.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'is_required' then v_required := (p_values ->> 'is_required')::boolean; end if;
    if p_values ? 'is_free_preview' then v_preview := (p_values ->> 'is_free_preview')::boolean; end if;
    if p_values ? 'lesson_type' then
      new_type := p_values ->> 'lesson_type';
      select id into new_type_id from public.lms_lesson_types where key = new_type and is_active and not is_deleted;
      if new_type_id is null then raise exception 'Pick a lesson type.' using errcode = 'P0001'; end if;
    end if;
    if p_values ? 'section_id' then
      new_section := (p_values ->> 'section_id')::uuid;
      if not exists (select 1 from public.lms_sections where id = new_section and course_version_id = v and not is_deleted) then
        raise exception 'Pick a section of this course.' using errcode = 'P0001';
      end if;
    end if;
  exception
    when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Check the values you entered.' using errcode = 'P0001';
  end;

  if v_required is null or v_preview is null then
    raise exception 'Choose yes or no.' using errcode = 'P0001';
  end if;

  if new_type is distinct from cur_type then
    -- The lesson's own files belong to its type; its exercise stays with the lesson.
    if exists (select 1 from public.lms_resources r where not r.is_deleted and r.lesson_id = p_id) then
      raise exception 'Remove this lesson''s files before changing its type.' using errcode = 'P0001';
    end if;
    if new_type = 'exercise' then
      insert into public.lms_exercises (lesson_id, course_version_id) values (p_id, v)
      on conflict (lesson_id) where not is_deleted do nothing;
    elsif cur_type = 'exercise' then
      -- An empty exercise only made sense as an Exercise lesson.
      if exists (
        select 1 from public.lms_exercises e
        where e.lesson_id = p_id and not e.is_deleted and btrim(coalesce(e.instructions, '')) = ''
          and exists (select 1 from public.lms_resources r where r.exercise_id = e.id and not r.is_deleted)
      ) then
        raise exception 'Write the exercise instructions or remove its files before changing the type.' using errcode = 'P0001';
      end if;
      delete from public.lms_exercises where lesson_id = p_id and btrim(coalesce(instructions, '')) = '';
    end if;
  end if;

  if new_section is distinct from cur.section_id then
    new_order := coalesce((select max(display_order) from public.lms_lessons where section_id = new_section), 0) + 1;
  end if;

  update public.lms_lessons
     set title = v_title, body = v_body, duration_seconds = v_duration, is_required = v_required,
         is_free_preview = v_preview, lesson_type_id = new_type_id, section_id = new_section, display_order = new_order
   where id = p_id;
  perform private.lms_audit('lesson.updated', 'lms_lessons', p_id::text, 'Updated lesson "' || v_title || '"');
end;
$$;

-- "Exercise for this lesson" (as OAS): any lesson can have one. Saving it empty removes it and
-- returns the files the API should delete; an Exercise lesson keeps its (empty) exercise.
drop function if exists public.lms_teach_exercise_save(uuid, text);
create function public.lms_teach_exercise_save(p_lesson uuid, p_instructions text)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  type_key text;
  v_title text;
  e_id uuid;
  paths text[];
  clean text := nullif(btrim(coalesce(p_instructions, '')), '');
begin
  select l.course_version_id, t.key, l.title into v, type_key, v_title
  from public.lms_lessons l join public.lms_lesson_types t on t.id = l.lesson_type_id
  where l.id = p_lesson and not l.is_deleted;
  if v is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  if length(clean) > 20000 then
    raise exception 'Keep the instructions to 20,000 characters.' using errcode = 'P0001';
  end if;
  select id into e_id from public.lms_exercises where lesson_id = p_lesson and not is_deleted for update;

  if clean is null and type_key <> 'exercise' then
    if e_id is null then return '{}'; end if;
    select coalesce(array_agg(storage_path), '{}') into paths from public.lms_resources where exercise_id = e_id;
    delete from public.lms_exercises where id = e_id;
    perform private.lms_audit('exercise.removed', 'lms_exercises', p_lesson::text, 'Removed the exercise from "' || v_title || '"');
    return private.lms_unshared_paths(paths);
  end if;

  insert into public.lms_exercises (lesson_id, course_version_id, instructions)
  values (p_lesson, v, clean)
  on conflict (lesson_id) where not is_deleted do update set instructions = excluded.instructions;
  perform private.lms_audit('exercise.saved', 'lms_exercises', p_lesson::text, 'Saved the exercise of "' || v_title || '"');
  return '{}';
end;
$$;

-- Exercise files: on any lesson once its exercise is saved (Exercise lessons: straight away).
create or replace function public.lms_teach_resource_add(
  p_course uuid, p_lesson uuid, p_for_exercise boolean, p_title text,
  p_file_name text, p_path text, p_mime text, p_size bigint
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  version_id uuid := private.lms_teach_editable_version(p_course);
  type_key text;
  v_exercise uuid;
  kind text;
  clean text := private.lms_text(p_title, 'file title', 1, 160);
  new_id uuid;
begin
  if p_path is null or p_path not like p_course::text || '/' || version_id::text || '/%' or p_path like '%..%' or length(p_path) > 400 then
    raise exception 'That file does not belong to this course.' using errcode = 'P0001';
  end if;
  if p_size is null or p_size <= 0 or p_size > 52428800 then
    raise exception 'Files can be up to 50 MB.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.lms_resources where storage_path = p_path) then
    raise exception 'That file is already added.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.lms_resources where course_version_id = version_id and not is_deleted) >= 200 then
    raise exception 'Up to 200 files in a course.' using errcode = 'P0001';
  end if;

  if p_lesson is null then
    kind := 'course';
  else
    select t.key into type_key
    from public.lms_lessons l join public.lms_lesson_types t on t.id = l.lesson_type_id
    where l.id = p_lesson and l.course_version_id = version_id and not l.is_deleted;
    if type_key is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
    if coalesce(p_for_exercise, false) then
      select id into v_exercise from public.lms_exercises where lesson_id = p_lesson and not is_deleted;
      if v_exercise is null then
        if type_key <> 'exercise' then
          raise exception 'Write what students should do and save the exercise first.' using errcode = 'P0001';
        end if;
        insert into public.lms_exercises (lesson_id, course_version_id) values (p_lesson, version_id) returning id into v_exercise;
      end if;
      kind := 'exercise';
    else
      if type_key = 'video' then
        raise exception 'Video lessons take a video. Attach files to the lesson''s exercise instead.' using errcode = 'P0001';
      end if;
      kind := 'lesson';
    end if;
  end if;

  insert into public.lms_resources (course_version_id, lesson_id, exercise_id, resource_type, title, file_name,
                                    storage_path, mime_type, size_bytes, display_order)
  values (
    version_id, case when kind = 'lesson' then p_lesson end, v_exercise, kind, clean, left(p_file_name, 255),
    p_path, p_mime, p_size,
    coalesce((
      select max(r.display_order) from public.lms_resources r
      where r.course_version_id = version_id and r.resource_type = kind
        and r.lesson_id is not distinct from case when kind = 'lesson' then p_lesson end
        and r.exercise_id is not distinct from v_exercise
    ), 0) + 1
  )
  returning id into new_id;
  perform private.lms_audit('file.added', 'lms_resources', new_id::text, 'Added file "' || clean || '"');
  return new_id;
end;
$$;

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
  -- As OAS: every section has at least one lesson with an exercise.
  if t.exercises_required and exists (
    select 1 from public.lms_sections s
    where s.course_version_id = p_version and not s.is_deleted
      and not exists (
        select 1 from public.lms_lessons l
        join public.lms_exercises e on e.lesson_id = l.id and not e.is_deleted
        where l.section_id = s.id and not l.is_deleted and btrim(coalesce(e.instructions, '')) <> ''
      )
  ) then
    problems := problems || 'Give every section at least one lesson with an exercise';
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

revoke all on function public.lms_teach_exercise_save(uuid, text) from public, anon;
grant execute on function public.lms_teach_exercise_save(uuid, text) to authenticated;
