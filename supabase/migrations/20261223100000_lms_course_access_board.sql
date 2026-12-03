-- Course access as OAS (CourseAccessPage, 00410_students_course, 00650_people_numbers): the Student
-- box lists students as soon as it opens (then narrows as you type), and the list shows each
-- access with the teacher, how it came, the student's progress and the access length, 20 a page.

create or replace function public.lms_admin_student_search(p_query text)
returns table (student_id uuid, full_name text, pgs_code text, email text)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_query, '')), 100), '');
begin
  perform private.lms_require_menu('lms-admin-access');
  return query
  select p.id, p.full_name, p.pgs_code, u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.pgs_code is not null
    and not exists (select 1 from public.staff_profiles sp where sp.user_id = p.id)
    and (q is null or p.full_name ilike '%' || q || '%' or p.pgs_code ilike '%' || q || '%' or u.email ilike '%' || q || '%')
  order by lower(coalesce(p.full_name, u.email)), p.id
  limit 20;
end;
$$;

create or replace function public.lms_admin_access_page(p_q text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-access');
  return (
    with prog as (select * from private.lms_progress(null)),
    base as (
      select e.id, e.student_id, e.course_id, e.source, e.reason, e.created_at, e.access_type, e.access_ends_at,
             coalesce(nullif(btrim(p.full_name), ''), u.email::text, 'Student') as student_name, p.pgs_code, u.email::text as student_email,
             c.title as course_title, private.lms_staff_name(c.creator_id) as teacher_name,
             nullif(gp.display_name, '') as given_by_name,
             pr.percent, pr.done, pr.total, pr.last_active
      from public.lms_enrolments e
      join public.profiles p on p.id = e.student_id
      join public.lms_courses c on c.id = e.course_id
      left join auth.users u on u.id = p.id
      left join public.staff_profiles gp on gp.user_id = e.given_by
      left join prog pr on pr.enrolment_id = e.id
      where not e.is_deleted
        and (q is null or p.full_name ilike '%' || q || '%' or p.pgs_code ilike '%' || q || '%'
             or u.email ilike '%' || q || '%' or c.title ilike '%' || q || '%')
    ),
    numbered as (select b.*, row_number() over (order by b.created_at desc, b.id) as n from base b)
    select jsonb_build_object(
      'total', (select count(*) from base),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'student_name', x.student_name, 'pgs_code', x.pgs_code, 'student_email', x.student_email,
          'course_title', x.course_title, 'teacher_name', x.teacher_name, 'source', x.source, 'reason', x.reason,
          'given_by_name', x.given_by_name, 'created_at', x.created_at,
          'access_ends_at', x.access_ends_at, 'expired', x.access_ends_at is not null and x.access_ends_at <= now(),
          'percent', coalesce(x.percent, 0), 'done', coalesce(x.done, 0), 'required', coalesce(x.total, 0),
          'started', x.last_active is not null
        ) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_access_page(text, integer) from public, anon;
grant execute on function public.lms_admin_access_page(text, integer) to authenticated;
