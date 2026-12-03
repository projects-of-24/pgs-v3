-- Course management as OAS (CourseManagementPage, 00400_course_management, 00670_learning_numbers):
-- tiles (courses by state, teachers, active students, average progress, sales "—"), search across
-- courses, teachers, categories, lessons and students, filters (price, status, teacher, category,
-- level) and sort, 20 a page; each course's Details: active students, average progress, rating,
-- who is taking it (with a search), recent activity and where they get to.

create or replace function public.lms_admin_course_board(
  p_q text, p_price text, p_status text, p_teacher uuid, p_category uuid, p_level uuid, p_sort text, p_page integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pr text := nullif(p_price, '');
  st text := nullif(p_status, '');
  s text := coalesce(nullif(p_sort, ''), 'newest');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-courses');
  if (pr is not null and pr not in ('free', 'paid'))
     or (st is not null and st not in ('published', 'pending_review', 'changes_requested', 'draft', 'archived'))
     or s not in ('newest', 'updated', 'title') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return (
    with prog as (select * from private.lms_progress(null)),
    live as (select * from public.lms_courses c where not c.is_deleted),
    base as (
      select c.id, c.title, c.status, c.is_free, c.price, c.created_at, c.updated_at, c.creator_id,
             private.lms_staff_name(c.creator_id) as teacher_name,
             cat.name as category_name, lv.name as level_name,
             coalesce(dv.version_no, cv.version_no) as version,
             dv.status as draft_status, dv.submitted_at,
             coalesce(c.current_version_id, c.draft_version_id) as shown_version
      from live c
      left join public.lms_categories cat on cat.id = c.category_id
      left join public.lms_levels lv on lv.id = c.level_id
      left join public.lms_course_versions cv on cv.id = c.current_version_id
      left join public.lms_course_versions dv on dv.id = c.draft_version_id
      where (pr is null or (pr = 'free' and c.is_free) or (pr = 'paid' and not c.is_free))
        and (st is null or c.status = st or (st = 'pending_review' and dv.status = 'pending_review'))
        and (p_teacher is null or c.creator_id = p_teacher)
        and (p_category is null or c.category_id = p_category)
        and (p_level is null or c.level_id = p_level)
        and (q is null
             or c.title ilike '%' || q || '%'
             or private.lms_staff_name(c.creator_id) ilike '%' || q || '%'
             or cat.name ilike '%' || q || '%'
             or exists (select 1 from public.lms_lessons l
                        where l.course_version_id in (c.current_version_id, c.draft_version_id) and not l.is_deleted
                          and l.title ilike '%' || q || '%')
             or exists (select 1 from public.lms_enrolments e join public.profiles p on p.id = e.student_id
                        where e.course_id = c.id and not e.is_deleted
                          and (p.full_name ilike '%' || q || '%' or p.pgs_code ilike '%' || q || '%')))
    ),
    numbered as (
      select b.*, row_number() over (order by
        case when s = 'title' then lower(b.title) end,
        case when s = 'updated' then b.updated_at end desc,
        b.created_at desc, b.id) as n
      from base b
    )
    select jsonb_build_object(
      'overview', jsonb_build_object(
        'courses', (select count(*) from live),
        'live', (select count(*) from live c where c.status = 'published'),
        'in_review', (select count(*) from live c
                      where c.status = 'pending_review'
                         or exists (select 1 from public.lms_course_versions v where v.id = c.draft_version_id and v.status = 'pending_review')),
        'draft', (select count(*) from live c where c.status in ('draft', 'changes_requested')),
        'archived', (select count(*) from live c where c.status = 'archived'),
        'teachers', (select count(distinct c.creator_id) from live c),
        'active_students', (select count(distinct p.student_id) from prog p where p.last_active > now() - interval '7 days'),
        'average_progress', (select round(avg(p.percent))::integer from prog p join live c on c.id = p.course_id where c.status = 'published'),
        'teacher_options', coalesce((
          select jsonb_agg(jsonb_build_object('id', t.creator_id, 'name', t.name) order by lower(t.name))
          from (select distinct c.creator_id, private.lms_staff_name(c.creator_id) as name from live c) t
        ), '[]'::jsonb),
        'categories', coalesce((
          select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.position, x.name)
          from public.lms_categories x where not x.is_deleted
        ), '[]'::jsonb),
        'levels', coalesce((
          select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.position, x.name)
          from public.lms_levels x where not x.is_deleted
        ), '[]'::jsonb)
      ),
      'total', (select count(*) from base),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', b.id, 'title', b.title, 'status', b.status, 'draft_status', b.draft_status,
          'is_free', b.is_free, 'price', b.price, 'teacher_name', b.teacher_name,
          'category_name', b.category_name, 'level_name', b.level_name,
          'version', b.version, 'submitted_at', b.submitted_at, 'updated_at', b.updated_at,
          'lesson_count', (select count(*) from public.lms_lessons l where l.course_version_id = b.shown_version and not l.is_deleted),
          'students', (select count(*) from prog p where p.course_id = b.id),
          'avg_progress', (select round(avg(p.percent))::integer from prog p where p.course_id = b.id),
          'rating', private.lms_rating_stats(null, b.id) - 'spread'
        ) order by b.n)
        from numbered b where b.n > (pg - 1) * 20 and b.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_course_board(text, text, text, uuid, uuid, uuid, text, integer) from public, anon;
grant execute on function public.lms_admin_course_board(text, text, text, uuid, uuid, uuid, text, integer) to authenticated;

-- One course's learning numbers for Details.
create or replace function public.lms_admin_course_learning(p_course uuid, p_q text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  v_version uuid;
begin
  perform private.lms_require_menu('lms-admin-courses');
  select coalesce(c.current_version_id, c.draft_version_id) into v_version
  from public.lms_courses c where c.id = p_course and not c.is_deleted;
  if not found then
    raise exception 'Course not found.' using errcode = 'P0002';
  end if;
  return (
    with prog as (select * from private.lms_progress(null) p where p.course_id = p_course)
    select jsonb_build_object(
      'students', (select count(*) from prog),
      'active_7d', (select count(*) from prog p where p.last_active > now() - interval '7 days'),
      'avg_progress', (select round(avg(p.percent))::integer from prog p),
      'completed', (select count(*) from prog p where p.completed),
      'rating', private.lms_rating_stats(null, p_course) - 'spread',
      'who', coalesce((
        select jsonb_agg(w order by w.last_active desc nulls last, w.name)
        from (
          select p.enrolment_id as id, private.lms_student_name(p.student_id) as name, pr.pgs_code, p.percent, p.last_active,
                 case when p.completed then 'completed' when p.done = 0 and p.last_active is null then 'not_started' else 'learning' end as status
          from prog p left join public.profiles pr on pr.id = p.student_id
          where q is null or private.lms_student_name(p.student_id) ilike '%' || q || '%' or pr.pgs_code ilike '%' || q || '%'
          order by p.last_active desc nulls last
          limit 20
        ) w
      ), '[]'::jsonb),
      'recent', coalesce((
        select jsonb_agg(r order by r.at desc)
        from (
          select private.lms_student_name(lp.student_id) as name, l.title as lesson, lp.status,
                 coalesce(lp.completed_at, lp.last_viewed_at, lp.updated_at) as at
          from public.lms_lesson_progress lp
          join public.lms_lessons l on l.id = lp.lesson_id
          where lp.course_id = p_course and not lp.is_deleted
          order by coalesce(lp.completed_at, lp.last_viewed_at, lp.updated_at) desc
          limit 8
        ) r
      ), '[]'::jsonb),
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'title', l.title,
          'finished', (select count(distinct lp.student_id) from public.lms_lesson_progress lp
                       join public.lms_lessons l2 on l2.id = lp.lesson_id
                       where lp.course_id = p_course and lp.status = 'completed' and not lp.is_deleted and l2.lesson_key = l.lesson_key)
        ) order by sc.display_order, l.display_order)
        from public.lms_lessons l
        join public.lms_sections sc on sc.id = l.section_id
        where l.course_version_id = v_version and not l.is_deleted
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_course_learning(uuid, text) from public, anon;
grant execute on function public.lms_admin_course_learning(uuid, text) to authenticated;
