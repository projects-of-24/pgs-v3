-- My students as OAS (StudentsPage, 00460_teach_students, 00660_teach_student_progress): tiles
-- (students, active this week, average progress, completed, at risk, rating, paid "—", watch time),
-- new students per week, where students are, how they joined, each course's numbers (20 a page)
-- and each enrolment with status, progress, last active, joined, posts, review, next lesson and
-- watch time (20 a page, with search, course, joined-by and sort). PGS shows the student's PGS
-- code where OAS shows the email. Progress keeps private.lms_progress (the completion rules).

-- Watch time: how far into each video lesson the student got.
create or replace function private.lms_watch_seconds(p_student uuid, p_course uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(least(greatest(p.position_seconds, 0), 86400)), 0)::bigint
  from public.lms_lesson_progress p
  where p.student_id = p_student and p.course_id = p_course and not p.is_deleted
$$;
revoke all on function private.lms_watch_seconds(uuid, uuid) from public;

create or replace function public.lms_teach_students_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  perform private.lms_require_menu('lms-teach-students');
  return (
    with prog as (
      select p.*, (p.active and not p.completed and coalesce(p.last_active, p.joined_at) < now() - interval '7 days') as at_risk
      from private.lms_progress(me) p
    ),
    rated as (
      select r.rating from public.lms_course_reviews r
      where r.creator_id = me and r.status = 'approved' and not r.is_deleted
    ),
    weeks as (
      select (date_trunc('week', now()) - make_interval(weeks => g))::date as week
      from generate_series(7, 0, -1) g
    )
    select jsonb_build_object(
      'students', (select count(distinct p.student_id) from prog p),
      'enrolments', (select count(*) from prog),
      'active_week', (select count(distinct p.student_id) from prog p where p.last_active > now() - interval '7 days'),
      'average_progress', coalesce((select round(avg(p.percent))::integer from prog p), 0),
      'completed', (select count(*) from prog p where p.completed),
      'at_risk', (select count(*) from prog p where p.at_risk),
      'watch_minutes', coalesce((select sum(private.lms_watch_seconds(p.student_id, p.course_id)) / 60 from prog p), 0)::integer,
      'rating', jsonb_build_object(
        'average', (select round(avg(r.rating), 1) from rated r),
        'count', (select count(*) from rated)
      ),
      'where', jsonb_build_object(
        'none', (select count(*) from prog p where p.percent = 0 and not p.completed),
        'quarter', (select count(*) from prog p where p.percent between 1 and 25 and not p.completed),
        'half', (select count(*) from prog p where p.percent between 26 and 50 and not p.completed),
        'three_quarters', (select count(*) from prog p where p.percent between 51 and 75 and not p.completed),
        'almost', (select count(*) from prog p where p.percent >= 76 and not p.completed),
        'done', (select count(*) from prog p where p.completed)
      ),
      'joined', jsonb_build_object(
        'purchase', (select count(*) from prog p where p.source = 'purchase'),
        'free', (select count(*) from prog p where p.source = 'free'),
        'given', (select count(*) from prog p where p.source = 'given')
      ),
      'weeks', (
        select jsonb_agg(jsonb_build_object(
          'week', w.week,
          'count', (select count(*) from prog p where p.joined_at >= w.week and p.joined_at < w.week + 7)
        ) order by w.week)
        from weeks w
      ),
      'courses', coalesce((
        select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by lower(c.title))
        from public.lms_courses c
        where c.creator_id = me and not c.is_deleted and c.current_version_id is not null
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_teach_students_overview() from public, anon;
grant execute on function public.lms_teach_students_overview() to authenticated;

-- Each live course's numbers, 20 a page (most students first).
create or replace function public.lms_teach_students_courses(p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-teach-students');
  return (
    with prog as (
      select p.*, (p.active and not p.completed and coalesce(p.last_active, p.joined_at) < now() - interval '7 days') as at_risk
      from private.lms_progress(me) p
    ),
    rows as (
      select c.id, c.title,
             count(p.enrolment_id) as students,
             count(p.enrolment_id) filter (where p.last_active > now() - interval '7 days') as active_7d,
             round(avg(p.percent))::integer as avg_progress,
             count(p.enrolment_id) filter (where p.completed) as completed,
             count(p.enrolment_id) filter (where p.at_risk) as at_risk,
             (select count(*) from public.lms_discussions d
               where d.course_id = c.id and d.parent_id is null and not d.is_deleted) as questions,
             (select round(avg(r.rating), 1) from public.lms_course_reviews r
               where r.course_id = c.id and r.status = 'approved' and not r.is_deleted) as rating
      from public.lms_courses c
      left join prog p on p.course_id = c.id
      where c.creator_id = me and not c.is_deleted and c.current_version_id is not null
      group by c.id, c.title
    ),
    numbered as (
      select r.*, row_number() over (order by r.students desc, lower(r.title), r.id) as n from rows r
    )
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'title', x.title, 'students', x.students, 'active_7d', x.active_7d,
          'avg_progress', x.avg_progress, 'completed', x.completed, 'at_risk', x.at_risk,
          'questions', x.questions, 'rating', x.rating
        ) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_teach_students_courses(integer) from public, anon;
grant execute on function public.lms_teach_students_courses(integer) to authenticated;

-- Each enrolment, 20 a page. p_joined: purchase | free | given (null = any way in);
-- p_sort: joined (default) | active | name.
create or replace function public.lms_teach_students_list(p_q text, p_course uuid, p_joined text, p_sort text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  j text := nullif(p_joined, '');
  s text := coalesce(nullif(p_sort, ''), 'joined');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-teach-students');
  if (j is not null and j not in ('purchase', 'free', 'given')) or s not in ('joined', 'active', 'name') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return (
    with prog as (
      select p.*, (p.active and not p.completed and coalesce(p.last_active, p.joined_at) < now() - interval '7 days') as at_risk
      from private.lms_progress(me) p
      where (p_course is null or p.course_id = p_course) and (j is null or p.source = j)
    ),
    base as (
      select p.*, private.lms_student_name(p.student_id) as name, pr.pgs_code, c.title as course_title, c.current_version_id
      from prog p
      join public.lms_courses c on c.id = p.course_id
      left join public.profiles pr on pr.id = p.student_id
      where q is null or private.lms_student_name(p.student_id) ilike '%' || q || '%'
            or pr.pgs_code ilike '%' || q || '%' or c.title ilike '%' || q || '%'
    ),
    numbered as (
      select b.*, row_number() over (order by
        case when s = 'name' then lower(b.name) end,
        case when s = 'active' then b.last_active end desc nulls last,
        b.joined_at desc, b.enrolment_id) as n
      from base b
    )
    select jsonb_build_object(
      'total', (select count(*) from base),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.enrolment_id, 'student_id', x.student_id, 'name', x.name, 'pgs_code', x.pgs_code,
          'course_id', x.course_id, 'course_title', x.course_title, 'source', x.source, 'joined_at', x.joined_at,
          'active', x.active, 'at_risk', x.at_risk,
          'status', case when x.completed then 'completed' when x.done = 0 and x.last_active is null then 'not_started' else 'learning' end,
          'percent', x.percent, 'done', x.done, 'required', x.total, 'last_active', x.last_active,
          'completed_at', case when x.completed then coalesce(
              (select e.completed_at from public.lms_enrolments e where e.id = x.enrolment_id),
              (select ct.completed_at from public.lms_certificates ct where ct.enrolment_id = x.enrolment_id and not ct.is_deleted limit 1),
              x.last_active) end,
          'watch_minutes', (private.lms_watch_seconds(x.student_id, x.course_id) / 60)::integer,
          'posts', (select count(*) from public.lms_discussions d
                     where d.course_id = x.course_id and d.student_id = x.student_id and d.sender_kind = 'student' and not d.is_deleted),
          'review', (select jsonb_build_object('rating', r.rating, 'status', r.status) from public.lms_course_reviews r
                      where r.course_id = x.course_id and r.student_id = x.student_id and not r.is_deleted
                      order by r.created_at desc limit 1),
          'next_lesson', (
            select l.title from public.lms_lessons l
            join public.lms_sections sc on sc.id = l.section_id
            where l.course_version_id = x.current_version_id and not l.is_deleted
              and not exists (
                select 1 from public.lms_lesson_progress lp
                join public.lms_lessons l2 on l2.id = lp.lesson_id
                where lp.student_id = x.student_id and lp.course_id = x.course_id and lp.status = 'completed'
                  and not lp.is_deleted and l2.lesson_key = l.lesson_key)
            order by sc.display_order, l.display_order
            limit 1)
        ) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_teach_students_list(text, uuid, text, text, integer) from public, anon;
grant execute on function public.lms_teach_students_list(text, uuid, text, text, integer) to authenticated;
