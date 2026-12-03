-- LMS Phase 2 · Course builder (creator). Builds on 20261203100000_lms_phase1_foundation.sql.
--
-- A creator (LMS (Creator) → My courses tick) builds courses they own. Every edit goes to the
-- course's draft version (lms_courses.draft_version_id); nothing is reviewed or published yet
-- (Phase 3). Reads go through RLS: the creator reads only their own courses; LMS admins with the
-- Course management or Review queue tick read every course (used from Phase 3).
-- Writes go through the security definer functions below. Each one checks the tick, that the
-- caller owns the course, and that the course is editable (draft or changes requested), then
-- writes public.admin_audit_logs (domain 'lms').
-- Files live in the private Supabase buckets lms-thumbnails / lms-resources. The API hands out a
-- signed upload link, the browser uploads straight to Storage, then the API checks the file and
-- calls the add function here. Paths are {course_id}/{version_id}/{uuid}-{name}.
-- Video stays a gap: a Video lesson can be added and titled, nothing is uploaded.

-- ───────────────────────── 1. Small schema additions ─────────────────────────

-- One exercise row per lesson.
create unique index if not exists lms_exercises_lesson_key on public.lms_exercises (lesson_id) where not is_deleted;

-- ───────────────────────── 2. Read access (RLS) ─────────────────────────

create or replace function private.lms_can_read_course(p_course uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.lms_courses c
    where c.id = p_course and not c.is_deleted
      and (
        (c.creator_id = auth.uid() and private.has_lms_menu('lms-teach-courses'))
        or private.has_lms_menu('lms-admin-courses')
        or private.has_lms_menu('lms-admin-review')
      )
  )
$$;

create or replace function private.lms_can_read_version(p_version uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.lms_course_versions v
    where v.id = p_version and private.lms_can_read_course(v.course_id)
  )
$$;

revoke all on function private.lms_can_read_course(uuid), private.lms_can_read_version(uuid) from public;
grant execute on function private.lms_can_read_course(uuid), private.lms_can_read_version(uuid) to authenticated;

grant select on public.lms_courses, public.lms_course_versions, public.lms_course_outcomes, public.lms_sections,
  public.lms_lessons, public.lms_exercises, public.lms_resources to authenticated;

create policy "lms read own or reviewed courses" on public.lms_courses
  for select to authenticated using (private.lms_can_read_course(id));
create policy "lms read course versions" on public.lms_course_versions
  for select to authenticated using (private.lms_can_read_course(course_id));
create policy "lms read course outcomes" on public.lms_course_outcomes
  for select to authenticated using (private.lms_can_read_version(course_version_id));
create policy "lms read sections" on public.lms_sections
  for select to authenticated using (private.lms_can_read_version(course_version_id));
create policy "lms read lessons" on public.lms_lessons
  for select to authenticated using (private.lms_can_read_version(course_version_id));
create policy "lms read exercises" on public.lms_exercises
  for select to authenticated using (private.lms_can_read_version(course_version_id));
create policy "lms read resources" on public.lms_resources
  for select to authenticated using (private.lms_can_read_version(course_version_id));

-- ───────────────────────── 3. Helpers ─────────────────────────

-- The draft version the caller may edit, or a refusal in words.
create or replace function private.lms_teach_editable_version(p_course uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_creator uuid;
  v_status text;
  v_draft uuid;
  v_deleted boolean;
begin
  perform private.lms_require_menu('lms-teach-courses');
  select creator_id, status, draft_version_id, is_deleted
    into v_creator, v_status, v_draft, v_deleted
  from public.lms_courses where id = p_course;
  if not found or v_deleted or v_creator is distinct from auth.uid() then
    raise exception 'That course no longer exists.' using errcode = 'P0002';
  end if;
  if v_status = 'pending_review' then
    raise exception 'This course is waiting for review, so it can''t be changed now.' using errcode = 'P0001';
  end if;
  if v_status = 'archived' then
    raise exception 'This course is archived, so it can''t be changed.' using errcode = 'P0001';
  end if;
  if v_draft is null then
    raise exception 'This course is live. Start a new draft to change it.' using errcode = 'P0001';
  end if;
  return v_draft;
end;
$$;

-- For rows that belong to a version: the course id, after checking the version is the editable draft.
create or replace function private.lms_teach_check_version(p_version uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_course uuid;
begin
  select course_id into v_course from public.lms_course_versions where id = p_version and not is_deleted;
  if v_course is null then
    raise exception 'That course no longer exists.' using errcode = 'P0002';
  end if;
  if private.lms_teach_editable_version(v_course) is distinct from p_version then
    raise exception 'This part belongs to a version that can''t be changed.' using errcode = 'P0001';
  end if;
  return v_course;
end;
$$;

create or replace function private.lms_slugify(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  s text;
begin
  s := regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g');
  s := trim(both '-' from left(trim(both '-' from s), 70));
  if length(s) < 3 then
    s := trim(both '-' from 'course-' || s);
  end if;
  return s;
end;
$$;

create or replace function private.lms_unique_slug(p_base text, p_except uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  base text := private.lms_slugify(p_base);
  candidate text := base;
  n integer := 1;
begin
  while exists (
    select 1 from public.lms_courses c
    where c.slug = candidate and not c.is_deleted and c.id is distinct from p_except
  ) loop
    n := n + 1;
    candidate := left(base, 74) || '-' || n;
  end loop;
  return candidate;
end;
$$;

-- Swap display_order with the neighbour above or below, inside the same scope columns.
create or replace function private.lms_move_row(p_table text, p_id uuid, p_direction text, p_scope text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  scope_sql text := '';
  col text;
  my_pos integer;
  other_id uuid;
  other_pos integer;
begin
  if p_direction is null or p_direction not in ('up', 'down') then
    raise exception 'Move up or down.' using errcode = 'P0001';
  end if;
  if p_table not in ('lms_course_outcomes', 'lms_sections', 'lms_lessons', 'lms_resources') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  foreach col in array p_scope loop
    scope_sql := scope_sql || format(' and t.%1$I is not distinct from (select s.%1$I from public.%2$I s where s.id = $1)', col, p_table);
  end loop;
  execute format('select display_order from public.%I where id = $1', p_table) into my_pos using p_id;
  if my_pos is null then
    raise exception 'That item no longer exists.' using errcode = 'P0002';
  end if;
  execute format(
    'select t.id, t.display_order from public.%I t where t.id <> $1 and not t.is_deleted %s and t.display_order %s $2 order by t.display_order %s limit 1',
    p_table, scope_sql,
    case when p_direction = 'up' then '<' else '>' end,
    case when p_direction = 'up' then 'desc' else 'asc' end
  ) into other_id, other_pos using p_id, my_pos;
  if other_id is null then
    return false;
  end if;
  execute format('update public.%I set display_order = case when id = $1 then $3 else $4 end where id in ($1, $2)', p_table)
    using p_id, other_id, other_pos, my_pos;
  return true;
end;
$$;

-- Short helper: the text, trimmed, or a refusal when it is empty or too long.
create or replace function private.lms_text(p_value text, p_label text, p_min integer, p_max integer)
returns text language plpgsql immutable set search_path = '' as $$
declare
  t text := btrim(coalesce(p_value, ''));
begin
  if length(t) < p_min then
    if p_min <= 1 then
      raise exception 'Give the % some text.', p_label using errcode = 'P0001';
    end if;
    raise exception 'The % needs at least % characters.', p_label, p_min using errcode = 'P0001';
  end if;
  if length(t) > p_max then
    raise exception 'Keep the % to % characters.', p_label, p_max using errcode = 'P0001';
  end if;
  return t;
end;
$$;

revoke all on function private.lms_teach_editable_version(uuid), private.lms_teach_check_version(uuid),
  private.lms_slugify(text), private.lms_unique_slug(text, uuid), private.lms_move_row(text, uuid, text, text[]),
  private.lms_text(text, text, integer, integer) from public;

-- ───────────────────────── 4. Courses ─────────────────────────

create or replace function public.lms_teach_course_create(p_title text, p_category_id uuid, p_level_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  clean text;
  course_id uuid;
  version_id uuid;
  sections text[];
  i integer;
begin
  perform private.lms_require_menu('lms-teach-courses');
  if not exists (select 1 from public.staff_profiles where user_id = auth.uid() and status = 'active') then
    raise exception 'Only active staff can create courses.' using errcode = '42501';
  end if;
  clean := private.lms_text(p_title, 'course title', 3, 120);
  if p_category_id is not null and not exists (
    select 1 from public.lms_categories where id = p_category_id and not is_deleted and not is_hidden
  ) then
    raise exception 'Pick a category from the list.' using errcode = 'P0001';
  end if;
  if p_level_id is not null and not exists (select 1 from public.lms_levels where id = p_level_id and not is_deleted) then
    raise exception 'Pick a level from the list.' using errcode = 'P0001';
  end if;

  insert into public.lms_courses (creator_id, category_id, level_id, title, slug)
  values (auth.uid(), p_category_id, p_level_id, clean, private.lms_unique_slug(clean, null))
  returning id into course_id;

  insert into public.lms_course_versions (course_id, version_no, title)
  values (course_id, 1, clean)
  returning id into version_id;

  update public.lms_courses set draft_version_id = version_id where id = course_id;

  -- Start with the template's default sections.
  select default_sections into sections from public.lms_course_template where id = 1;
  if sections is not null then
    for i in 1 .. coalesce(array_length(sections, 1), 0) loop
      insert into public.lms_sections (course_version_id, title, display_order)
      values (version_id, left(sections[i], 80), i);
    end loop;
  end if;

  perform private.lms_audit('course.created', 'lms_courses', course_id::text, 'Created course "' || clean || '"');
  return course_id;
end;
$$;

-- p_values: only the fields to change. Returns the names of the fields that changed.
create or replace function public.lms_teach_course_update(p_course uuid, p_values jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  editable constant text[] := array[
    'title', 'slug', 'description', 'who_its_for', 'category_id', 'level_id',
    'price', 'is_free', 'access_type', 'access_months'
  ];
  version_id uuid;
  published uuid;
  k text;
  before_c jsonb;
  before_v jsonb;
  after_c jsonb;
  after_v jsonb;
  changed text[] := '{}';
  v_title text;
  v_slug text;
  v_description text;
  v_who text;
  v_price numeric(10, 2);
  v_is_free boolean;
  v_access_type text;
  v_access_months integer;
  v_category uuid;
  v_level uuid;
begin
  version_id := private.lms_teach_editable_version(p_course);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Check what you sent.' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_values) loop
    if not (k = any(editable)) then
      raise exception 'Unknown field: %', k using errcode = 'P0001';
    end if;
  end loop;

  select to_jsonb(c), c.current_version_id, c.category_id, c.level_id, c.slug, c.access_type, c.access_months
    into before_c, published, v_category, v_level, v_slug, v_access_type, v_access_months
  from public.lms_courses c where c.id = p_course for update;
  select to_jsonb(v), v.title, v.description, v.who_its_for, v.price, v.is_free
    into before_v, v_title, v_description, v_who, v_price, v_is_free
  from public.lms_course_versions v where v.id = version_id for update;

  begin
    if p_values ? 'title' then
      v_title := private.lms_text(p_values ->> 'title', 'course title', 3, 120);
    end if;
    if p_values ? 'description' then
      v_description := nullif(btrim(coalesce(p_values ->> 'description', '')), '');
      if length(v_description) > 20000 then
        raise exception 'Keep the description to 20,000 characters.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'who_its_for' then
      v_who := nullif(btrim(coalesce(p_values ->> 'who_its_for', '')), '');
      if length(v_who) > 2000 then
        raise exception 'Keep "Who it''s for" to 2,000 characters.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'slug' then
      v_slug := lower(btrim(coalesce(p_values ->> 'slug', '')));
      if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) not between 3 and 80 then
        raise exception 'The web address may use a–z, 0–9 and single dashes, 3 to 80 characters.' using errcode = 'P0001';
      end if;
      if exists (select 1 from public.lms_courses c where c.slug = v_slug and c.id <> p_course and not c.is_deleted) then
        raise exception 'Another course already uses that web address.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'category_id' then
      v_category := nullif(p_values ->> 'category_id', '')::uuid;
      if v_category is not null and v_category is distinct from (before_c ->> 'category_id')::uuid and not exists (
        select 1 from public.lms_categories where id = v_category and not is_deleted and not is_hidden
      ) then
        raise exception 'Pick a category from the list.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'level_id' then
      v_level := nullif(p_values ->> 'level_id', '')::uuid;
      if v_level is not null and not exists (select 1 from public.lms_levels where id = v_level and not is_deleted) then
        raise exception 'Pick a level from the list.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'is_free' then
      v_is_free := (p_values ->> 'is_free')::boolean;
    end if;
    if p_values ? 'price' then
      v_price := (p_values ->> 'price')::numeric(10, 2);
      if v_price is null or v_price < 0 or v_price > 1000000 then
        raise exception 'Enter a price from 0 to 10,00,000.' using errcode = 'P0001';
      end if;
    end if;
    if v_is_free then
      v_price := 0;
    end if;
    if p_values ? 'access_type' then
      v_access_type := p_values ->> 'access_type';
      if v_access_type is null or v_access_type not in ('lifetime', 'fixed') then
        raise exception 'Choose lifetime or a fixed number of months.' using errcode = 'P0001';
      end if;
    end if;
    if p_values ? 'access_months' then
      v_access_months := nullif(p_values ->> 'access_months', '')::integer;
    end if;
    if v_access_type = 'fixed' and (v_access_months is null or v_access_months not between 1 and 120) then
      raise exception 'Enter access months from 1 to 120.' using errcode = 'P0001';
    end if;
    if v_access_type = 'lifetime' then
      v_access_months := null;
    end if;
  exception
    when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Check the values you entered.' using errcode = 'P0001';
  end;

  update public.lms_course_versions
     set title = v_title, description = v_description, who_its_for = v_who, price = v_price, is_free = v_is_free
   where id = version_id;

  update public.lms_courses
     set slug = v_slug, category_id = v_category, level_id = v_level,
         access_type = v_access_type, access_months = v_access_months,
         -- Until the course is published, the course row mirrors its draft (for lists).
         title = case when published is null then v_title else title end,
         description = case when published is null then v_description else description end,
         who_its_for = case when published is null then v_who else who_its_for end,
         price = case when published is null then v_price else price end,
         is_free = case when published is null then v_is_free else is_free end
   where id = p_course;

  select to_jsonb(c) into after_c from public.lms_courses c where c.id = p_course;
  select to_jsonb(v) into after_v from public.lms_course_versions v where v.id = version_id;
  foreach k in array editable loop
    if coalesce(before_v -> k, before_c -> k) is distinct from coalesce(after_v -> k, after_c -> k) then
      changed := array_append(changed, k);
    end if;
  end loop;
  if array_length(changed, 1) is not null then
    perform private.lms_audit('course.updated', 'lms_courses', p_course::text,
      'Changed ' || array_to_string(changed, ', ') || ' on "' || v_title || '"');
  end if;
  return changed;
end;
$$;

-- Copies the course's draft (or live version) into a new draft course. Files and the thumbnail
-- are not copied (they are separate stored objects).
create or replace function public.lms_teach_course_duplicate(p_course uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  src record;
  src_version uuid;
  new_course uuid;
  new_version uuid;
  new_title text;
  sec record;
  new_section uuid;
  les record;
  new_lesson uuid;
begin
  perform private.lms_require_menu('lms-teach-courses');
  select c.id, c.creator_id, c.category_id, c.level_id, c.access_type, c.access_months,
         coalesce(c.draft_version_id, c.current_version_id) as version_id
    into src
  from public.lms_courses c
  where c.id = p_course and not c.is_deleted and c.creator_id = auth.uid();
  if src.id is null then
    raise exception 'That course no longer exists.' using errcode = 'P0002';
  end if;
  src_version := src.version_id;

  select left('Copy of ' || v.title, 120) into new_title from public.lms_course_versions v where v.id = src_version;

  insert into public.lms_courses (creator_id, category_id, level_id, title, slug, access_type, access_months, description, who_its_for, price, is_free)
  select auth.uid(), src.category_id, src.level_id, new_title, private.lms_unique_slug(new_title, null),
         src.access_type, src.access_months, v.description, v.who_its_for, v.price, v.is_free
  from public.lms_course_versions v where v.id = src_version
  returning id into new_course;

  insert into public.lms_course_versions (course_id, version_no, title, description, who_its_for, price, is_free)
  select new_course, 1, new_title, v.description, v.who_its_for, v.price, v.is_free
  from public.lms_course_versions v where v.id = src_version
  returning id into new_version;

  update public.lms_courses set draft_version_id = new_version where id = new_course;

  insert into public.lms_course_outcomes (course_version_id, outcome_text, display_order)
  select new_version, o.outcome_text, o.display_order
  from public.lms_course_outcomes o where o.course_version_id = src_version and not o.is_deleted;

  for sec in
    select s.id, s.title, s.description, s.display_order from public.lms_sections s
    where s.course_version_id = src_version and not s.is_deleted order by s.display_order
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
      insert into public.lms_exercises (lesson_id, course_version_id, instructions)
      select new_lesson, new_version, e.instructions
      from public.lms_exercises e where e.lesson_id = les.id and not e.is_deleted;
    end loop;
  end loop;

  perform private.lms_audit('course.duplicated', 'lms_courses', new_course::text,
    'Duplicated course ' || p_course::text || ' as "' || new_title || '"');
  return new_course;
end;
$$;

-- Removes a course that was never published. Returns the stored files the API should delete.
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
  update public.lms_courses set is_deleted = true, thumbnail_path = null where id = p_course;
  update public.lms_course_versions set is_deleted = true, status = 'discarded' where course_id = p_course;
  perform private.lms_audit('course.discarded', 'lms_courses', p_course::text, 'Discarded course "' || v_title || '"');
  if v_thumb is not null then
    paths := array_append(paths, 'thumb:' || v_thumb);
  end if;
  return paths;
end;
$$;

-- Sets (or clears, with null) the thumbnail. Returns the previous path so the API can delete it.
create or replace function public.lms_teach_course_set_thumbnail(p_course uuid, p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  version_id uuid;
  old_path text;
begin
  version_id := private.lms_teach_editable_version(p_course);
  if p_path is not null and (
    p_path not like p_course::text || '/' || version_id::text || '/%' or p_path like '%..%' or length(p_path) > 400
  ) then
    raise exception 'That file does not belong to this course.' using errcode = 'P0001';
  end if;
  select thumbnail_path into old_path from public.lms_courses where id = p_course for update;
  update public.lms_courses set thumbnail_path = p_path where id = p_course;
  perform private.lms_audit(case when p_path is null then 'course.thumbnail_removed' else 'course.thumbnail_set' end,
    'lms_courses', p_course::text, case when p_path is null then 'Removed thumbnail' else 'Set thumbnail' end);
  return old_path;
end;
$$;

-- ───────────────────────── 5. Outcomes ("What you'll learn") ─────────────────────────

create or replace function public.lms_teach_outcome_add(p_course uuid, p_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  version_id uuid := private.lms_teach_editable_version(p_course);
  clean text := private.lms_text(p_text, 'point', 1, 120);
  new_id uuid;
begin
  if (select count(*) from public.lms_course_outcomes where course_version_id = version_id and not is_deleted) >= 20 then
    raise exception 'Up to 20 points.' using errcode = 'P0001';
  end if;
  insert into public.lms_course_outcomes (course_version_id, outcome_text, display_order)
  values (version_id, clean, coalesce((select max(display_order) from public.lms_course_outcomes where course_version_id = version_id), 0) + 1)
  returning id into new_id;
  perform private.lms_audit('outcome.added', 'lms_course_outcomes', new_id::text, 'Added "' || clean || '"');
  return new_id;
end;
$$;

create or replace function public.lms_teach_outcome_update(p_id uuid, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  clean text;
begin
  select course_version_id into v from public.lms_course_outcomes where id = p_id and not is_deleted;
  if v is null then raise exception 'That point no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  clean := private.lms_text(p_text, 'point', 1, 120);
  update public.lms_course_outcomes set outcome_text = clean where id = p_id;
  perform private.lms_audit('outcome.updated', 'lms_course_outcomes', p_id::text, 'Changed to "' || clean || '"');
end;
$$;

create or replace function public.lms_teach_outcome_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  select course_version_id into v from public.lms_course_outcomes where id = p_id and not is_deleted;
  if v is null then raise exception 'That point no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  delete from public.lms_course_outcomes where id = p_id;
  perform private.lms_audit('outcome.deleted', 'lms_course_outcomes', p_id::text, 'Deleted a point');
end;
$$;

create or replace function public.lms_teach_outcome_move(p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  select course_version_id into v from public.lms_course_outcomes where id = p_id and not is_deleted;
  if v is null then raise exception 'That point no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  perform private.lms_move_row('lms_course_outcomes', p_id, p_direction, array['course_version_id']);
end;
$$;

-- ───────────────────────── 6. Sections ─────────────────────────

create or replace function public.lms_teach_section_add(p_course uuid, p_title text, p_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  version_id uuid := private.lms_teach_editable_version(p_course);
  clean text := private.lms_text(p_title, 'section title', 1, 80);
  descr text := nullif(btrim(coalesce(p_description, '')), '');
  new_id uuid;
begin
  if length(descr) > 2000 then
    raise exception 'Keep the section description to 2,000 characters.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.lms_sections where course_version_id = version_id and not is_deleted) >= 50 then
    raise exception 'Up to 50 sections.' using errcode = 'P0001';
  end if;
  insert into public.lms_sections (course_version_id, title, description, display_order)
  values (version_id, clean, descr, coalesce((select max(display_order) from public.lms_sections where course_version_id = version_id), 0) + 1)
  returning id into new_id;
  perform private.lms_audit('section.added', 'lms_sections', new_id::text, 'Added section "' || clean || '"');
  return new_id;
end;
$$;

create or replace function public.lms_teach_section_update(p_id uuid, p_title text, p_description text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  clean text;
  descr text := nullif(btrim(coalesce(p_description, '')), '');
begin
  select course_version_id into v from public.lms_sections where id = p_id and not is_deleted;
  if v is null then raise exception 'That section no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  clean := private.lms_text(p_title, 'section title', 1, 80);
  if length(descr) > 2000 then
    raise exception 'Keep the section description to 2,000 characters.' using errcode = 'P0001';
  end if;
  update public.lms_sections set title = clean, description = descr where id = p_id;
  perform private.lms_audit('section.updated', 'lms_sections', p_id::text, 'Updated section "' || clean || '"');
end;
$$;

-- Deletes the section and its lessons. Returns the stored files the API should delete.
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
  return paths;
end;
$$;

create or replace function public.lms_teach_section_move(p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  select course_version_id into v from public.lms_sections where id = p_id and not is_deleted;
  if v is null then raise exception 'That section no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  perform private.lms_move_row('lms_sections', p_id, p_direction, array['course_version_id']);
end;
$$;

-- ───────────────────────── 7. Lessons and exercises ─────────────────────────

create or replace function public.lms_teach_lesson_add(p_section uuid, p_type_key text, p_title text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  type_id uuid;
  clean text;
  new_id uuid;
begin
  select course_version_id into v from public.lms_sections where id = p_section and not is_deleted;
  if v is null then raise exception 'That section no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  select id into type_id from public.lms_lesson_types where key = p_type_key and is_active and not is_deleted;
  if type_id is null then raise exception 'Pick a lesson type.' using errcode = 'P0001'; end if;
  clean := private.lms_text(p_title, 'lesson title', 1, 120);
  if (select count(*) from public.lms_lessons where course_version_id = v and not is_deleted) >= 500 then
    raise exception 'Up to 500 lessons in a course.' using errcode = 'P0001';
  end if;
  insert into public.lms_lessons (section_id, course_version_id, lesson_type_id, title, display_order)
  values (p_section, v, type_id, clean, coalesce((select max(display_order) from public.lms_lessons where section_id = p_section), 0) + 1)
  returning id into new_id;
  if p_type_key = 'exercise' then
    insert into public.lms_exercises (lesson_id, course_version_id) values (new_id, v);
  end if;
  perform private.lms_audit('lesson.added', 'lms_lessons', new_id::text, 'Added ' || p_type_key || ' lesson "' || clean || '"');
  return new_id;
end;
$$;

-- p_values: title, body, duration_seconds, is_required, is_free_preview, lesson_type, section_id.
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
    if exists (
      select 1 from public.lms_resources r
      where not r.is_deleted and (r.lesson_id = p_id or r.exercise_id in (select e.id from public.lms_exercises e where e.lesson_id = p_id))
    ) then
      raise exception 'Remove this lesson''s files before changing its type.' using errcode = 'P0001';
    end if;
    delete from public.lms_exercises where lesson_id = p_id;
    if new_type = 'exercise' then
      insert into public.lms_exercises (lesson_id, course_version_id) values (p_id, v);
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

-- Deletes the lesson. Returns the stored files the API should delete.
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
  return paths;
end;
$$;

create or replace function public.lms_teach_lesson_move(p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  select course_version_id into v from public.lms_lessons where id = p_id and not is_deleted;
  if v is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  perform private.lms_move_row('lms_lessons', p_id, p_direction, array['section_id']);
end;
$$;

create or replace function public.lms_teach_exercise_save(p_lesson uuid, p_instructions text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  type_key text;
  clean text := nullif(btrim(coalesce(p_instructions, '')), '');
begin
  select l.course_version_id, t.key into v, type_key
  from public.lms_lessons l join public.lms_lesson_types t on t.id = l.lesson_type_id
  where l.id = p_lesson and not l.is_deleted;
  if v is null then raise exception 'That lesson no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  if type_key <> 'exercise' then
    raise exception 'Only exercise lessons have instructions.' using errcode = 'P0001';
  end if;
  if length(clean) > 20000 then
    raise exception 'Keep the instructions to 20,000 characters.' using errcode = 'P0001';
  end if;
  insert into public.lms_exercises (lesson_id, course_version_id, instructions)
  values (p_lesson, v, clean)
  on conflict (lesson_id) where not is_deleted do update set instructions = excluded.instructions;
  perform private.lms_audit('exercise.saved', 'lms_exercises', p_lesson::text, 'Saved exercise instructions');
end;
$$;

-- ───────────────────────── 8. Files (lms-resources bucket) ─────────────────────────

-- p_lesson null → a course file. p_for_exercise → the exercise file of an exercise lesson.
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
    if type_key = 'video' then
      raise exception 'Video lessons take a video, which comes later (VdoCipher).' using errcode = 'P0001';
    end if;
    if coalesce(p_for_exercise, false) then
      if type_key <> 'exercise' then
        raise exception 'Only exercise lessons have exercise files.' using errcode = 'P0001';
      end if;
      select id into v_exercise from public.lms_exercises where lesson_id = p_lesson and not is_deleted;
      if v_exercise is null then
        insert into public.lms_exercises (lesson_id, course_version_id) values (p_lesson, version_id) returning id into v_exercise;
      end if;
      kind := 'exercise';
    else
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

create or replace function public.lms_teach_resource_rename(p_id uuid, p_title text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  clean text;
begin
  select course_version_id into v from public.lms_resources where id = p_id and not is_deleted;
  if v is null then raise exception 'That file no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  clean := private.lms_text(p_title, 'file title', 1, 160);
  update public.lms_resources set title = clean where id = p_id;
  perform private.lms_audit('file.renamed', 'lms_resources', p_id::text, 'Renamed file to "' || clean || '"');
end;
$$;

-- Returns the stored path so the API can delete the object.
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
  return v_path;
end;
$$;

create or replace function public.lms_teach_resource_move(p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  select course_version_id into v from public.lms_resources where id = p_id and not is_deleted;
  if v is null then raise exception 'That file no longer exists.' using errcode = 'P0002'; end if;
  perform private.lms_teach_check_version(v);
  perform private.lms_move_row('lms_resources', p_id, p_direction, array['course_version_id', 'resource_type', 'lesson_id', 'exercise_id']);
end;
$$;

-- For the upload API: the draft version files go under, after the same checks as every edit.
create or replace function public.lms_teach_upload_target(p_course uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  return private.lms_teach_editable_version(p_course);
end;
$$;

-- ───────────────────────── 9. Grants ─────────────────────────

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.lms_teach_course_create(text, uuid, uuid)',
    'public.lms_teach_course_update(uuid, jsonb)',
    'public.lms_teach_course_duplicate(uuid)',
    'public.lms_teach_course_discard(uuid)',
    'public.lms_teach_course_set_thumbnail(uuid, text)',
    'public.lms_teach_outcome_add(uuid, text)',
    'public.lms_teach_outcome_update(uuid, text)',
    'public.lms_teach_outcome_delete(uuid)',
    'public.lms_teach_outcome_move(uuid, text)',
    'public.lms_teach_section_add(uuid, text, text)',
    'public.lms_teach_section_update(uuid, text, text)',
    'public.lms_teach_section_delete(uuid)',
    'public.lms_teach_section_move(uuid, text)',
    'public.lms_teach_lesson_add(uuid, text, text)',
    'public.lms_teach_lesson_update(uuid, jsonb)',
    'public.lms_teach_lesson_delete(uuid)',
    'public.lms_teach_lesson_move(uuid, text)',
    'public.lms_teach_exercise_save(uuid, text)',
    'public.lms_teach_resource_add(uuid, uuid, boolean, text, text, text, text, bigint)',
    'public.lms_teach_resource_rename(uuid, text)',
    'public.lms_teach_resource_delete(uuid)',
    'public.lms_teach_resource_move(uuid, text)',
    'public.lms_teach_upload_target(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
