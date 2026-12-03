-- Ratings and reviews as OAS (ReviewsPage, 00440_teacher_reviews): a card for All courses and one
-- for every course (rating, stars, count), the picked course's rating, last 30 days and stars
-- spread, What needs you, and the reviews 20 a page with view (all / needs attention), search,
-- reply status and sort. Only approved reviews (and hidden ones) show; replies wait for approval.

-- Approved ratings in the last 30 days and those still without a reply.
create or replace function private.lms_rating_extra(p_creator uuid, p_course uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'last_30_days', count(*) filter (where r.created_at > now() - interval '30 days'),
    'to_reply', count(*) filter (where not exists (
      select 1 from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted)))
  from public.lms_course_reviews r
  where r.status = 'approved' and not r.is_deleted
    and r.creator_id = p_creator and (p_course is null or r.course_id = p_course)
$$;
revoke all on function private.lms_rating_extra(uuid, uuid) from public;

create or replace function public.lms_teach_rating_board_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  perform private.lms_require_menu('lms-teach-ratings');
  return jsonb_build_object(
    'all', private.lms_rating_stats(me, null) || private.lms_rating_extra(me, null),
    'needs', jsonb_build_object(
      'no_reply', (select count(*) from public.lms_course_reviews r
                   where r.creator_id = me and r.status = 'approved' and not r.is_deleted
                     and not exists (select 1 from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted)),
      'low', (select count(*) from public.lms_course_reviews r
              where r.creator_id = me and r.status = 'approved' and r.rating <= 3 and not r.is_deleted),
      'hidden', (select count(*) from public.lms_course_reviews r where r.creator_id = me and r.status = 'hidden' and not r.is_deleted)
    ),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title)
                       || private.lms_rating_stats(me, c.id) || private.lms_rating_extra(me, c.id)
                       order by c.created_at desc, c.id)
      from public.lms_courses c
      where c.creator_id = me and not c.is_deleted
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.lms_teach_rating_board_overview() from public, anon;
grant execute on function public.lms_teach_rating_board_overview() to authenticated;

-- p_view: all | attention (approved, no reply yet or 3 stars or lower). p_reply: any | replied |
-- not_replied. p_sort: newest | oldest | lowest | highest. p_q: review text or student name.
create or replace function public.lms_teach_rating_page(
  p_view text, p_course uuid, p_q text, p_reply text, p_sort text, p_page integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v text := coalesce(nullif(p_view, ''), 'all');
  rp text := coalesce(nullif(p_reply, ''), 'any');
  s text := coalesce(nullif(p_sort, ''), 'newest');
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.lms_require_menu('lms-teach-ratings');
  if v not in ('all', 'attention') or rp not in ('any', 'replied', 'not_replied')
     or s not in ('newest', 'oldest', 'lowest', 'highest') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return (
    with base as (
      select r.id, r.rating, r.created_at,
             exists (select 1 from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted) as replied
      from public.lms_course_reviews r
      where r.creator_id = me and not r.is_deleted and r.status in ('approved', 'hidden')
        and (p_course is null or r.course_id = p_course)
        and (q is null or r.review ilike '%' || q || '%' or private.lms_student_name(r.student_id) ilike '%' || q || '%')
    ),
    picked as (
      select b.* from base b
      join public.lms_course_reviews r on r.id = b.id
      where (v = 'all' or (r.status = 'approved' and (b.rating <= 3 or not b.replied)))
        and (rp = 'any' or (rp = 'replied' and b.replied) or (rp = 'not_replied' and not b.replied))
    ),
    numbered as (
      select p.id, row_number() over (order by
        case s when 'lowest' then p.rating when 'highest' then -p.rating else 0 end,
        case when s = 'oldest' then extract(epoch from p.created_at) else -extract(epoch from p.created_at) end,
        p.id) as n
      from picked p
    )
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
revoke all on function public.lms_teach_rating_page(text, uuid, text, text, text, integer) from public, anon;
grant execute on function public.lms_teach_rating_page(text, uuid, text, text, text, integer) to authenticated;
