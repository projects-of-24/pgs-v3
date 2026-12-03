-- Admin Ratings and reviews as OAS (ReviewsAdminPage, 00440_teacher_reviews): Approvals with a
-- course filter, Courses and badges (each course's rating and spread; badges wait, "—"), and
-- Reviews with search, status, course, teacher and rating filters. All 20 a page.

create or replace function public.lms_admin_rating_filters()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-ratings');
  return jsonb_build_object(
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by lower(c.title), c.id)
      from public.lms_courses c
      where not c.is_deleted and exists (select 1 from public.lms_course_reviews r where r.course_id = c.id and not r.is_deleted)
    ), '[]'::jsonb),
    'teachers', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name))
      from (select distinct r.creator_id as id, private.lms_staff_name(r.creator_id) as name
            from public.lms_course_reviews r where not r.is_deleted) t
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.lms_admin_rating_filters() from public, anon;
grant execute on function public.lms_admin_rating_filters() to authenticated;

-- Approvals, oldest first. p_kind: all | ratings | replies.
create or replace function public.lms_admin_rating_queue_page(p_kind text, p_course uuid, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k text := coalesce(nullif(p_kind, ''), 'all');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-ratings');
  if k not in ('all', 'ratings', 'replies') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return (
    with items as (
      select r.created_at as at, r.id as rid, null::uuid as pid, 'rating' as kind
      from public.lms_course_reviews r
      where k in ('all', 'ratings') and r.status = 'pending' and not r.is_deleted and (p_course is null or r.course_id = p_course)
      union all
      select p.updated_at, r.id, p.id, 'reply'
      from public.lms_review_replies p join public.lms_course_reviews r on r.id = p.review_id
      where k in ('all', 'replies') and p.status = 'pending' and not p.is_deleted and not r.is_deleted
        and (p_course is null or r.course_id = p_course)
    ),
    numbered as (select i.*, row_number() over (order by i.at, i.rid, i.kind) as n from items i)
    select jsonb_build_object(
      'total', (select count(*) from items),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(
          case when x.kind = 'rating' then jsonb_build_object('kind', 'rating', 'waiting_since', x.at) || private.lms_rating_json(x.rid)
          else jsonb_build_object('kind', 'reply', 'waiting_since', x.at, 'reply_id', x.pid,
                                  'reply_text', (select p.reply from public.lms_review_replies p where p.id = x.pid),
                                  'own', (select p.creator_id = auth.uid() from public.lms_review_replies p where p.id = x.pid))
               || private.lms_rating_json(x.rid) end
          order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_rating_queue_page(text, uuid, integer) from public, anon;
grant execute on function public.lms_admin_rating_queue_page(text, uuid, integer) to authenticated;

-- Courses and badges: every course (not deleted) with its live rating and spread, best rated first.
create or replace function public.lms_admin_rating_courses(p_q text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-ratings');
  return (
    with rows as (
      select c.id, c.title, private.lms_staff_name(c.creator_id) as teacher_name, cat.name as category_name,
             (select count(*) from public.lms_enrolments e where e.course_id = c.id and not e.is_deleted) as students,
             (select count(*) from public.lms_course_reviews r where r.course_id = c.id and r.status = 'approved'
                and r.reported_at is not null and r.report_decided_at is null and not r.is_deleted) as reported,
             private.lms_rating_stats(null, c.id) as stats
      from public.lms_courses c
      left join public.lms_categories cat on cat.id = c.category_id
      where not c.is_deleted
        and (q is null or c.title ilike '%' || q || '%' or private.lms_staff_name(c.creator_id) ilike '%' || q || '%')
    ),
    numbered as (
      select r.*, row_number() over (order by (r.stats ->> 'count')::integer desc, (r.stats ->> 'average')::numeric desc nulls last,
                                              lower(r.title), r.id) as n
      from rows r
    )
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'teacher_name', x.teacher_name,
          'category_name', x.category_name, 'students', x.students, 'reported', x.reported, 'stats', x.stats) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_rating_courses(text, integer) from public, anon;
grant execute on function public.lms_admin_rating_courses(text, integer) to authenticated;

-- Reviews, newest first. p_filter: all | reported | live | hidden | rejected | pending.
create or replace function public.lms_admin_rating_list_page(
  p_filter text, p_q text, p_course uuid, p_teacher uuid, p_rating integer, p_page integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  f text := coalesce(nullif(p_filter, ''), 'all');
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-admin-ratings');
  if f not in ('all', 'reported', 'live', 'hidden', 'rejected', 'pending') or (p_rating is not null and p_rating not between 1 and 5) then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return (
    with picked as (
      select r.id, r.created_at
      from public.lms_course_reviews r
      join public.lms_courses c on c.id = r.course_id
      where not r.is_deleted
        and case f
              when 'reported' then r.status = 'approved' and r.reported_at is not null and r.report_decided_at is null
              when 'live' then r.status = 'approved'
              when 'hidden' then r.status = 'hidden'
              when 'rejected' then r.status = 'rejected'
              when 'pending' then r.status = 'pending'
              else true end
        and (p_course is null or r.course_id = p_course)
        and (p_teacher is null or r.creator_id = p_teacher)
        and (p_rating is null or r.rating = p_rating)
        and (q is null or r.review ilike '%' || q || '%' or c.title ilike '%' || q || '%'
             or private.lms_student_name(r.student_id) ilike '%' || q || '%'
             or private.lms_staff_name(r.creator_id) ilike '%' || q || '%')
    ),
    numbered as (select p.*, row_number() over (order by p.created_at desc, p.id) as n from picked p)
    select jsonb_build_object(
      'total', (select count(*) from picked),
      'page', pg,
      'rows', coalesce((
        select jsonb_agg(private.lms_rating_json(x.id) order by x.n)
        from numbered x where x.n > (pg - 1) * 20 and x.n <= pg * 20
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.lms_admin_rating_list_page(text, text, uuid, uuid, integer, integer) from public, anon;
grant execute on function public.lms_admin_rating_list_page(text, text, uuid, uuid, integer, integer) to authenticated;
