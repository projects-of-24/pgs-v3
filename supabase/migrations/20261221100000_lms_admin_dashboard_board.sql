-- LMS overview as OAS (OverviewPage, 00620_admin_dashboard): adds New sign-ups this month (against
-- the same days of last month), Sign-ups and Tickets a week, the student funnel for the last 30
-- days, Students and Active teachers totals, and Top courses and Teachers 20 a page. A sign-up is
-- a PGS student account (a profile with a PGS code that is not staff).

create or replace function private.lms_signups_between(p_from timestamptz, p_to timestamptz)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.profiles p
  where p.pgs_code is not null and p.created_at >= p_from and p.created_at < p_to
    and not exists (select 1 from public.staff_profiles sp where sp.user_id = p.id)
$$;
revoke all on function private.lms_signups_between(timestamptz, timestamptz) from public;

create or replace function public.lms_admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb := public.lms_admin_overview();
  today date := (now() at time zone 'Asia/Kolkata')::date;
  month_start date := date_trunc('month', today)::date;
  last_start date := (date_trunc('month', today) - interval '1 month')::date;
  day_no integer := extract(day from today)::integer;
  support boolean := private.has_lms_menu('lms-admin-support');
  since timestamptz := now() - interval '30 days';
begin
  base := jsonb_set(base, '{month,signups}', to_jsonb(private.lms_signups_between(
    month_start::timestamp at time zone 'Asia/Kolkata', now())));
  base := jsonb_set(base, '{month,signups_last}', to_jsonb(private.lms_signups_between(
    last_start::timestamp at time zone 'Asia/Kolkata',
    least(last_start + day_no, month_start)::timestamp at time zone 'Asia/Kolkata')));
  base := jsonb_set(base, '{weekly}', coalesce((
    select jsonb_agg(w || jsonb_build_object(
      'signups', private.lms_signups_between(
        ((w ->> 'week')::date)::timestamp at time zone 'Asia/Kolkata',
        ((w ->> 'week')::date + 7)::timestamp at time zone 'Asia/Kolkata'),
      'tickets', case when support then (
        select count(*) from public.lms_support_tickets t where not t.is_deleted
          and t.created_at >= ((w ->> 'week')::date)::timestamp at time zone 'Asia/Kolkata'
          and t.created_at < ((w ->> 'week')::date + 7)::timestamp at time zone 'Asia/Kolkata') end
    ) order by w ->> 'week')
    from jsonb_array_elements(base -> 'weekly') w
  ), '[]'::jsonb));
  return base || jsonb_build_object(
    'funnel', (
      with s as (
        select p.id from public.profiles p
        where p.pgs_code is not null and p.created_at >= since
          and not exists (select 1 from public.staff_profiles sp where sp.user_id = p.id)
      )
      select jsonb_build_object(
        'signups', (select count(*) from s),
        'enrolled', (select count(*) from s where exists (
          select 1 from public.lms_enrolments e where e.student_id = s.id and not e.is_deleted)),
        'started', (select count(*) from s where exists (
          select 1 from public.lms_lesson_progress lp where lp.student_id = s.id and not lp.is_deleted)),
        'completed', (select count(*) from s where exists (
          select 1 from private.lms_progress(null) pr where pr.student_id = s.id and pr.completed)),
        'reviewed', (select count(*) from s where exists (
          select 1 from public.lms_course_reviews r where r.student_id = s.id and not r.is_deleted))
      )
    ),
    'students', (
      select count(*) from public.profiles p
      where p.pgs_code is not null and not exists (select 1 from public.staff_profiles sp where sp.user_id = p.id)
    ),
    'tickets_metric', support
  );
end;
$$;
revoke all on function public.lms_admin_dashboard() from public, anon;
grant execute on function public.lms_admin_dashboard() to authenticated;

-- Top courses, 20 a page: live courses by students.
create or replace function public.lms_admin_dashboard_courses(p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-overview');
  return (
    with prog as (select * from private.lms_progress(null)),
    rows as (
      select c.id, c.title, private.lms_staff_name(c.creator_id) as teacher, cat.name as category,
             count(p.enrolment_id) as students,
             count(p.enrolment_id) filter (where p.completed) as completed,
             (private.lms_rating_stats(null, c.id) ->> 'average')::numeric as rating,
             (private.lms_rating_stats(null, c.id) ->> 'count')::integer as ratings
      from public.lms_courses c
      left join public.lms_categories cat on cat.id = c.category_id
      left join prog p on p.course_id = c.id
      where c.status = 'published' and not c.is_deleted
      group by c.id, c.title, c.creator_id, cat.name
    ),
    numbered as (select r.*, row_number() over (order by r.students desc, lower(r.title), r.id) as n from rows r)
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'teacher', x.teacher, 'category', x.category,
          'students', x.students, 'completed', x.completed, 'rating', x.rating, 'ratings', x.ratings) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_dashboard_courses(integer) from public, anon;
grant execute on function public.lms_admin_dashboard_courses(integer) to authenticated;

-- Teachers, 20 a page: everyone with a course, by courses.
create or replace function public.lms_admin_dashboard_teachers(p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-overview');
  return (
    with prog as (select * from private.lms_progress(null)),
    rows as (
      select c.creator_id as id, private.lms_staff_name(c.creator_id) as name,
             count(distinct c.id) as courses,
             (select count(*) from prog p where p.creator_id = c.creator_id) as students,
             (private.lms_rating_stats(c.creator_id, null) ->> 'average')::numeric as rating
      from public.lms_courses c
      where not c.is_deleted
      group by c.creator_id
    ),
    numbered as (select r.*, row_number() over (order by r.courses desc, lower(r.name), r.id) as n from rows r)
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'courses', x.courses, 'students', x.students, 'rating', x.rating) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_dashboard_teachers(integer) from public, anon;
grant execute on function public.lms_admin_dashboard_teachers(integer) to authenticated;
