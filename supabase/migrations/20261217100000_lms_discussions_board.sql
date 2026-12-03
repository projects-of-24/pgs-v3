-- Discussions as OAS (DiscussionsPage, 00450_student_discussions): tiles (All questions, Waiting
-- for you, Answered, Courses with questions, Students asking), Overall / By course / By lesson /
-- By student views, filters (search, status, course, student, sort) and each question shown with
-- its replies and a reply box, 20 a page.

-- The overview adds the course and student counts and the students for the Student filter.
create or replace function public.lms_teach_discussion_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  perform private.lms_require_menu('lms-teach-discussions');
  return jsonb_build_object(
    'all', (select count(*) from public.lms_discussions d where d.creator_id = me and d.parent_id is null and not d.is_deleted),
    'waiting', (select count(*) from public.lms_discussions d where d.creator_id = me and d.parent_id is null and d.status = 'open' and not d.is_deleted),
    'answered', (select count(*) from public.lms_discussions d where d.creator_id = me and d.parent_id is null and d.status = 'answered' and not d.is_deleted),
    'closed', (select count(*) from public.lms_discussions d where d.creator_id = me and d.parent_id is null and d.status = 'closed' and not d.is_deleted),
    'courses_count', (select count(distinct d.course_id) from public.lms_discussions d where d.creator_id = me and d.parent_id is null and not d.is_deleted),
    'students_count', (select count(distinct d.student_id) from public.lms_discussions d where d.creator_id = me and d.parent_id is null and not d.is_deleted),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by c.title)
      from public.lms_courses c
      where c.creator_id = me and not c.is_deleted
        and exists (select 1 from public.lms_discussions d where d.course_id = c.id and d.parent_id is null and not d.is_deleted)
    ), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.student_id, 'name', s.name) order by lower(s.name))
      from (
        select distinct d.student_id, private.lms_student_name(d.student_id) as name
        from public.lms_discussions d
        where d.creator_id = me and d.parent_id is null and not d.is_deleted
      ) s
    ), '[]'::jsonb)
  );
end;
$$;

-- One page of questions (20), each with its replies; p_group 'course' | 'lesson' | 'student' adds
-- the box each belongs to (ordered by box, then activity) and how many questions that box holds.
create or replace function public.lms_teach_discussion_board(
  p_status text, p_course uuid, p_student uuid, p_q text, p_sort text, p_group text, p_page integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  st text := coalesce(nullif(p_status, ''), 'any');
  s text := coalesce(nullif(p_sort, ''), 'newest');
  g text := nullif(p_group, '');
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
  result jsonb;
begin
  perform private.lms_require_menu('lms-teach-discussions');
  if st not in ('waiting', 'answered', 'closed', 'any') or s not in ('newest', 'oldest')
     or (g is not null and g not in ('course', 'lesson', 'student')) then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  with base as (
    select d.id, d.title, d.body, d.status, d.created_at, d.course_id, d.lesson_id, d.student_id,
           coalesce((select max(r.created_at) from public.lms_discussions r where r.parent_id = d.id and not r.is_deleted), d.created_at) as last_at,
           private.lms_student_name(d.student_id) as student_name,
           (select p.pgs_code from public.profiles p where p.id = d.student_id) as pgs_code,
           c.title as course_title, l.title as lesson_title
    from public.lms_discussions d
    join public.lms_courses c on c.id = d.course_id
    left join public.lms_lessons l on l.id = d.lesson_id
    where d.creator_id = me and d.parent_id is null and not d.is_deleted
      and (p_course is null or d.course_id = p_course)
      and (p_student is null or d.student_id = p_student)
      and case st when 'waiting' then d.status = 'open' when 'answered' then d.status = 'answered'
                  when 'closed' then d.status = 'closed' else true end
      and (q is null or d.title ilike '%' || q || '%' or d.body ilike '%' || q || '%' or c.title ilike '%' || q || '%'
           or l.title ilike '%' || q || '%' or private.lms_student_name(d.student_id) ilike '%' || q || '%')
  ), grouped as (
    select b.*,
           case g when 'course' then b.course_id::text
                  when 'lesson' then coalesce(b.lesson_id::text, 'course:' || b.course_id::text)
                  when 'student' then b.student_id::text end as group_key,
           case g when 'course' then b.course_title
                  when 'lesson' then b.course_title || ' · ' || coalesce(b.lesson_title, 'Whole course')
                  when 'student' then b.student_name end as group_label
    from base b
  ), numbered as (
    select x.*, count(*) over (partition by x.group_key) as group_total,
           row_number() over (order by
             case when g is null then '' else lower(x.group_label) end, x.group_key,
             case when s = 'oldest' then extract(epoch from x.last_at) else -extract(epoch from x.last_at) end, x.id) as n
    from grouped x
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', r.title, 'body', r.body, 'status', r.status, 'created_at', r.created_at, 'last_at', r.last_at,
        'student_name', r.student_name, 'pgs_code', r.pgs_code, 'course_id', r.course_id, 'course_title', r.course_title,
        'lesson_title', r.lesson_title,
        'group', case when g is null then null else jsonb_build_object('key', r.group_key, 'label', r.group_label, 'total', r.group_total) end,
        'replies', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', m.id, 'sender_kind', m.sender_kind, 'body', m.body, 'at', m.created_at,
            'name', case when m.sender_kind = 'creator' then private.lms_staff_name(m.creator_id) else private.lms_student_name(m.student_id) end
          ) order by m.created_at)
          from public.lms_discussions m where m.parent_id = r.id and not m.is_deleted
        ), '[]'::jsonb)
      ) order by r.n)
      from numbered r
      where r.n > (pg - 1) * 20 and r.n <= pg * 20
    ), '[]'::jsonb)
  ) into result;
  return result || jsonb_build_object('page', pg);
end;
$$;
revoke all on function public.lms_teach_discussion_board(text, uuid, uuid, text, text, text, integer) from public, anon;
grant execute on function public.lms_teach_discussion_board(text, uuid, uuid, text, text, text, integer) to authenticated;
