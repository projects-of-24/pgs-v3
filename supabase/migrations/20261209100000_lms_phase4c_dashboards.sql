-- LMS Phase 4C: Creator dashboard, My students and LMS overview, as OAS
-- (00420_teach_dashboard, 00460/00660 teach students and progress, 00620_admin_dashboard).
-- Progress follows the completion rules (Phase 4B): required lessons only, or every lesson, of
-- the course's live version. Lessons are matched by lesson_key, so progress survives a new version.
-- Sales, orders and revenue stay "—" in the app (no checkout), as in OAS.

create index if not exists lms_enrolments_creator_idx on public.lms_enrolments (creator_id, created_at desc) where not is_deleted;
create index if not exists lms_enrolments_course_idx on public.lms_enrolments (course_id) where not is_deleted;
create index if not exists lms_lesson_progress_student_course_idx on public.lms_lesson_progress (student_id, course_id) where not is_deleted;
create index if not exists lms_discussions_creator_open_idx on public.lms_discussions (creator_id) where parent_id is null and status = 'open' and not is_deleted;

-- Every (or one creator's) enrolment with its progress.
create or replace function private.lms_progress(p_creator uuid)
returns table (
  enrolment_id uuid, student_id uuid, course_id uuid, creator_id uuid, source text, joined_at timestamptz,
  done integer, total integer, percent integer, completed boolean, last_active timestamptz, active boolean
)
language sql stable security definer set search_path = '' as $$
  with r as (
    select progress_counts, complete_at from public.lms_completion_rules where id = 1
  ),
  en as (
    select e.* from public.lms_enrolments e
    where not e.is_deleted and (p_creator is null or e.creator_id = p_creator)
  ),
  keys as (
    select c.id as course_id, l.lesson_key
    from public.lms_courses c
    join public.lms_lessons l on l.course_version_id = c.current_version_id and not l.is_deleted
    cross join r
    where c.id in (select en.course_id from en) and (r.progress_counts = 'all' or l.is_required)
  ),
  totals as (
    select k.course_id, count(*)::integer as total from keys k group by k.course_id
  ),
  seen as (
    select en.id as enrolment_id,
           count(distinct k.lesson_key)::integer as done,
           max(p.last_viewed_at) as last_active
    from en
    join public.lms_lesson_progress p on p.student_id = en.student_id and p.course_id = en.course_id and not p.is_deleted
    join public.lms_lessons l on l.id = p.lesson_id
    left join keys k on p.status = 'completed' and k.course_id = en.course_id and k.lesson_key = l.lesson_key
    group by en.id
  )
  select en.id, en.student_id, en.course_id, en.creator_id, en.source, en.created_at,
         coalesce(s.done, 0),
         coalesce(t.total, 0),
         case when coalesce(t.total, 0) = 0 then 0 else least(100, round(100.0 * coalesce(s.done, 0) / t.total))::integer end,
         en.completed_at is not null
           or (coalesce(t.total, 0) > 0 and 100.0 * coalesce(s.done, 0) / t.total >= (select r.complete_at from r)),
         s.last_active,
         en.access_ends_at is null or en.access_ends_at > now()
  from en
  left join totals t on t.course_id = en.course_id
  left join seen s on s.enrolment_id = en.id
$$;
revoke all on function private.lms_progress(uuid) from public;

-- ── Creator dashboard ───────────────────────────────────────────────────────

create or replace function public.lms_teach_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  perform private.lms_require_menu('lms-teach-dashboard');
  return (
    with prog as (select * from private.lms_progress(me))
    select jsonb_build_object(
      'name', private.lms_staff_name(me),
      'questions_waiting', (select count(*) from public.lms_discussions d
                            where d.creator_id = me and d.parent_id is null and d.status = 'open' and not d.is_deleted),
      'learners', (select count(distinct p.student_id) from prog p where p.active),
      'completions', (select count(*) from prog p where p.completed),
      'rating', (select round(avg(r.rating)::numeric, 1) from public.lms_course_reviews r
                 where r.creator_id = me and r.status = 'approved' and not r.is_deleted),
      'ratings', (select count(*) from public.lms_course_reviews r where r.creator_id = me and r.status = 'approved' and not r.is_deleted),
      'changes_requested', (select count(*) from public.lms_courses c join public.lms_course_versions v on v.id = c.draft_version_id
                            where c.creator_id = me and not c.is_deleted and v.status = 'changes_requested'),
      'in_review', (select count(*) from public.lms_courses c join public.lms_course_versions v on v.id = c.draft_version_id
                    where c.creator_id = me and not c.is_deleted and v.status = 'pending_review'),
      'total', (select count(*) from public.lms_courses c where c.creator_id = me and not c.is_deleted),
      'courses', coalesce((
        select jsonb_agg(x order by x.updated_at desc)
        from (
          select c.id, c.title, c.status, c.updated_at, v.status as draft_status, vv.price, vv.is_free,
                 (select count(*) from public.lms_lessons l where l.course_version_id = coalesce(c.draft_version_id, c.current_version_id) and not l.is_deleted) as lessons,
                 (select count(distinct p.student_id) from prog p where p.course_id = c.id and p.active) as learners,
                 (select count(*) from prog p where p.course_id = c.id and p.completed) as completed
          from public.lms_courses c
          left join public.lms_course_versions v on v.id = c.draft_version_id
          left join public.lms_course_versions vv on vv.id = coalesce(c.draft_version_id, c.current_version_id)
          where c.creator_id = me and not c.is_deleted
          order by c.updated_at desc
          limit 8
        ) x
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- ── My students ─────────────────────────────────────────────────────────────

-- p_course: one of my courses, or null for all. p_q: name or PGS code.
create or replace function public.lms_teach_students(p_course uuid, p_q text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  perform private.lms_require_menu('lms-teach-students');
  if p_course is not null and not exists (select 1 from public.lms_courses c where c.id = p_course and c.creator_id = me and not c.is_deleted) then
    raise exception 'Course not found.' using errcode = 'P0002';
  end if;
  return (
    with prog as (
      select p.* from private.lms_progress(me) p where p_course is null or p.course_id = p_course
    ),
    staled as (
      select p.*, (not p.completed and coalesce(p.last_active, p.joined_at) < now() - interval '7 days') as at_risk
      from prog p
    )
    select jsonb_build_object(
      'summary', jsonb_build_object(
        'learners', (select count(distinct s.student_id) from staled s where s.active),
        'enrolments', (select count(*) from staled s),
        'active_week', (select count(distinct s.student_id) from staled s where s.last_active > now() - interval '7 days'),
        'average', coalesce((select round(avg(s.percent))::integer from staled s), 0),
        'completed', (select count(*) from staled s where s.completed),
        'at_risk', (select count(*) from staled s where s.at_risk and s.active)
      ),
      'where', jsonb_build_object(
        'none', (select count(*) from staled s where s.percent = 0 and not s.completed),
        'quarter', (select count(*) from staled s where s.percent between 1 and 25 and not s.completed),
        'half', (select count(*) from staled s where s.percent between 26 and 50 and not s.completed),
        'three_quarters', (select count(*) from staled s where s.percent between 51 and 75 and not s.completed),
        'almost', (select count(*) from staled s where s.percent between 76 and 100 and not s.completed),
        'done', (select count(*) from staled s where s.completed)
      ),
      'courses', coalesce((
        select jsonb_agg(x order by x.learners desc, x.title)
        from (
          select c.id, c.title, c.status,
                 count(s.enrolment_id) filter (where s.active) as learners,
                 coalesce(round(avg(s.percent))::integer, 0) as average,
                 count(s.enrolment_id) filter (where s.completed) as completed
          from public.lms_courses c
          left join staled s on s.course_id = c.id
          where c.creator_id = me and not c.is_deleted and c.current_version_id is not null
            and (p_course is null or c.id = p_course)
          group by c.id, c.title, c.status
        ) x
      ), '[]'::jsonb),
      'rows', coalesce((
        select jsonb_agg(x order by x.last_active desc nulls last, x.joined_at desc)
        from (
          select s.enrolment_id, s.student_id, pr.full_name, pr.pgs_code, c.title as course_title, s.course_id,
                 s.source, s.joined_at, s.done, s.total, s.percent, s.last_active, s.active, s.at_risk,
                 case when s.completed then 'completed' when s.done = 0 and s.last_active is null then 'not_started' else 'learning' end as status
          from staled s
          join public.profiles pr on pr.id = s.student_id
          join public.lms_courses c on c.id = s.course_id
          where q is null or pr.full_name ilike '%' || q || '%' or pr.pgs_code ilike '%' || q || '%'
          order by s.last_active desc nulls last, s.joined_at desc
          limit 300
        ) x
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- ── LMS overview (admin) ────────────────────────────────────────────────────

create or replace function public.lms_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  month_start date := date_trunc('month', today)::date;
  last_start date := (date_trunc('month', today) - interval '1 month')::date;
  day_no integer := extract(day from today)::integer;
  last_end timestamptz;
begin
  perform private.lms_require_menu('lms-admin-overview');
  -- The same days of last month (capped at its length).
  last_end := (least(last_start + day_no, month_start)::timestamp at time zone 'Asia/Kolkata');
  return (
    with prog as (select * from private.lms_progress(null))
    select jsonb_build_object(
      'name', private.lms_staff_name(auth.uid()),
      'tiles', jsonb_build_object(
        'reviews', case when private.has_lms_menu('lms-admin-review') then
          (select count(*) from public.lms_review_queue q where q.status in ('waiting', 'in_review') and not q.is_deleted) end,
        'tickets', case when private.has_lms_menu('lms-admin-support') then
          (select count(*) from public.lms_support_tickets t where t.status in ('open', 'in_progress') and not t.is_deleted) end,
        'tickets_high', case when private.has_lms_menu('lms-admin-support') then
          (select count(*) from public.lms_support_tickets t where t.status in ('open', 'in_progress') and t.priority = 'high' and not t.is_deleted) end,
        'signatures', case when private.has_lms_menu('lms-admin-completion') then
          (select count(*) from public.lms_certificate_signatures s where s.status = 'pending' and not s.is_deleted) end,
        'ratings', case when private.has_lms_menu('lms-admin-ratings') then
          (select count(*) from public.lms_course_reviews r where r.status in ('pending', 'reported') and not r.is_deleted) end,
        'webinars', case when private.has_lms_menu('lms-admin-webinars') then
          (select count(*) from public.lms_webinars w where w.status = 'pending_approval' and not w.is_deleted) end
      ),
      'month', jsonb_build_object(
        'day', day_no,
        'days', extract(day from (date_trunc('month', today) + interval '1 month - 1 day'))::integer,
        'enrolments', (select count(*) from public.lms_enrolments e where not e.is_deleted
                       and e.created_at >= (month_start::timestamp at time zone 'Asia/Kolkata')),
        'enrolments_last', (select count(*) from public.lms_enrolments e where not e.is_deleted
                            and e.created_at >= (last_start::timestamp at time zone 'Asia/Kolkata') and e.created_at < last_end),
        'completion_rate', coalesce((select round(100.0 * count(*) filter (where p.completed) / nullif(count(*), 0))::integer from prog p where p.active), 0),
        'average_rating', (select round(avg(r.rating)::numeric, 1) from public.lms_course_reviews r where r.status = 'approved' and not r.is_deleted)
      ),
      'weekly', (
        select jsonb_agg(jsonb_build_object(
          'week', w.week_start,
          'enrolments', (select count(*) from public.lms_enrolments e where not e.is_deleted
                         and e.created_at >= (w.week_start::timestamp at time zone 'Asia/Kolkata')
                         and e.created_at < ((w.week_start + 7)::timestamp at time zone 'Asia/Kolkata')),
          'completions', (select count(*) from public.lms_enrolments e where not e.is_deleted and e.completed_at is not null
                          and e.completed_at >= (w.week_start::timestamp at time zone 'Asia/Kolkata')
                          and e.completed_at < ((w.week_start + 7)::timestamp at time zone 'Asia/Kolkata'))
        ) order by w.week_start)
        from (
          select (date_trunc('week', today::timestamp)::date - 7 * g) as week_start from generate_series(0, 11) g
        ) w
      ),
      'totals', jsonb_build_object(
        'learners', (select count(distinct p.student_id) from prog p where p.active),
        'creators', (select count(distinct c.creator_id) from public.lms_courses c where c.status = 'published' and not c.is_deleted),
        'published', (select count(*) from public.lms_courses c where c.status = 'published' and not c.is_deleted),
        'enrolments', (select count(*) from prog p where p.active),
        'ratings', (select count(*) from public.lms_course_reviews r where r.status = 'approved' and not r.is_deleted),
        'tickets', (select count(*) from public.lms_support_tickets t where t.status in ('open', 'in_progress') and not t.is_deleted)
      ),
      'top_courses', coalesce((
        select jsonb_agg(x order by x.learners desc, x.title)
        from (
          select c.id, c.title, private.lms_staff_name(c.creator_id) as creator_name,
                 count(p.enrolment_id) filter (where p.active) as learners,
                 count(p.enrolment_id) filter (where p.completed) as completed,
                 (select round(avg(r.rating)::numeric, 1) from public.lms_course_reviews r
                  where r.course_id = c.id and r.status = 'approved' and not r.is_deleted) as rating
          from public.lms_courses c
          left join prog p on p.course_id = c.id
          where c.status = 'published' and not c.is_deleted
          group by c.id, c.title, c.creator_id
          order by count(p.enrolment_id) filter (where p.active) desc, c.title
          limit 10
        ) x
      ), '[]'::jsonb),
      'categories', coalesce((
        select jsonb_agg(x order by x.learners desc, x.name)
        from (
          select cat.name, count(distinct p.student_id) filter (where p.active) as learners
          from public.lms_categories cat
          join public.lms_courses c on c.category_id = cat.id and not c.is_deleted and c.status = 'published'
          left join prog p on p.course_id = c.id
          where not cat.is_deleted
          group by cat.name
        ) x
      ), '[]'::jsonb)
    )
  );
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_teach_dashboard()',
    'public.lms_teach_students(uuid, text)',
    'public.lms_admin_overview()'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
