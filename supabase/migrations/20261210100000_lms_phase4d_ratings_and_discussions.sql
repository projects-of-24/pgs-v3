-- LMS Phase 4D: Ratings and reviews (creator ↔ admin) and Discussions (creator), as OAS.
--
-- Ratings (OAS 00440 / 00630):
--   A learner's rating waits for approval (pending → approved | rejected with a reason). Only approved
--   ratings count. The creator replies once per rating; the reply waits for approval too, and
--   editing it sends it back. The creator can report a live rating once; it stays live until the
--   admin keeps it or hides it. The admin can also hide any live rating and show it again.
--   Nobody approves their own reply, except Super Admin.
-- Discussions (OAS 00450): a learner's question under a course (or one lesson). Replies sit in the
--   same table (parent_id). The question waits ('open') until the creator replies ('answered');
--   the creator can also close it, or open it again.
-- Learners write ratings and questions from the learner pages, which come later; these functions
-- are the staff side. Tables exist since Phase 1 (RLS on, no browser grants).

-- ── Ratings: columns OAS keeps ──────────────────────────────────────────────
alter table public.lms_course_reviews drop constraint if exists lms_course_reviews_status_check;
alter table public.lms_course_reviews add constraint lms_course_reviews_status_check
  check (status in ('pending', 'approved', 'rejected', 'hidden'));
alter table public.lms_course_reviews
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 500),
  add column if not exists reported_at timestamptz,
  add column if not exists report_decided_at timestamptz,
  add column if not exists report_decided_by uuid references auth.users(id) on delete set null;
create index if not exists lms_course_reviews_creator_idx on public.lms_course_reviews (creator_id, created_at desc) where not is_deleted;
create index if not exists lms_course_reviews_status_idx on public.lms_course_reviews (status, created_at) where not is_deleted;

alter table public.lms_review_replies
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 500);
create unique index if not exists lms_review_replies_review_key on public.lms_review_replies (review_id) where not is_deleted;
create index if not exists lms_review_replies_status_idx on public.lms_review_replies (status, updated_at) where not is_deleted;

create index if not exists lms_discussions_creator_idx on public.lms_discussions (creator_id, updated_at desc) where parent_id is null and not is_deleted;
create index if not exists lms_discussions_parent_idx on public.lms_discussions (parent_id, created_at) where parent_id is not null and not is_deleted;

create or replace function private.lms_student_name(p_student uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(p.full_name), '') from public.profiles p where p.id = p_student), 'Learner')
$$;
revoke all on function private.lms_student_name(uuid) from public;

-- One rating for the pages: learner, course, creator, report and reply.
create or replace function private.lms_rating_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'rating', r.rating, 'review', r.review, 'status', r.status, 'created_at', r.created_at,
    'rejection_reason', r.rejection_reason,
    'student_name', private.lms_student_name(r.student_id),
    'pgs_code', (select p.pgs_code from public.profiles p where p.id = r.student_id),
    'course_id', r.course_id, 'course_title', c.title,
    'creator_id', r.creator_id, 'creator_name', private.lms_staff_name(r.creator_id),
    'reported', r.reported_at is not null and r.report_decided_at is null and r.status = 'approved',
    'report_reason', r.report_reason, 'reported_at', r.reported_at, 'report_decided_at', r.report_decided_at,
    'reply', (select jsonb_build_object('id', p.id, 'reply', p.reply, 'status', p.status, 'updated_at', p.updated_at,
                                        'rejection_reason', p.rejection_reason)
              from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted)
  )
  from public.lms_course_reviews r
  join public.lms_courses c on c.id = r.course_id
  where r.id = p_id
$$;
revoke all on function private.lms_rating_json(uuid) from public;

-- Approved ratings: { average, count, spread: {"1".."5"} }. p_creator / p_course narrow it.
create or replace function private.lms_rating_stats(p_creator uuid, p_course uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'average', round(avg(r.rating)::numeric, 1),
    'count', count(*),
    'spread', jsonb_build_object(
      '1', count(*) filter (where r.rating = 1), '2', count(*) filter (where r.rating = 2),
      '3', count(*) filter (where r.rating = 3), '4', count(*) filter (where r.rating = 4),
      '5', count(*) filter (where r.rating = 5)))
  from public.lms_course_reviews r
  where r.status = 'approved' and not r.is_deleted
    and (p_creator is null or r.creator_id = p_creator)
    and (p_course is null or r.course_id = p_course)
$$;
revoke all on function private.lms_rating_stats(uuid, uuid) from public;

-- ── Creator: Ratings and reviews ────────────────────────────────────────────

create or replace function public.lms_teach_rating_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  perform private.lms_require_menu('lms-teach-ratings');
  return private.lms_rating_stats(me, null) || jsonb_build_object(
    'to_reply', (select count(*) from public.lms_course_reviews r
                 where r.creator_id = me and r.status = 'approved' and not r.is_deleted
                   and not exists (select 1 from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted)),
    'low', (select count(*) from public.lms_course_reviews r
            where r.creator_id = me and r.status = 'approved' and r.rating <= 3 and not r.is_deleted),
    'hidden', (select count(*) from public.lms_course_reviews r where r.creator_id = me and r.status = 'hidden' and not r.is_deleted),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) || private.lms_rating_stats(me, c.id) order by c.title)
      from public.lms_courses c
      where c.creator_id = me and not c.is_deleted
        and exists (select 1 from public.lms_course_reviews r where r.course_id = c.id and r.status in ('approved', 'hidden') and not r.is_deleted)
    ), '[]'::jsonb)
  );
end;
$$;

-- This creator's live ratings (and hidden ones). p_view: 'all' | 'attention' (no reply yet, or
-- 3 stars or lower). p_sort: 'newest' | 'oldest' | 'lowest' | 'highest'. Up to 200.
create or replace function public.lms_teach_rating_list(p_view text, p_course uuid, p_sort text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v text := coalesce(nullif(p_view, ''), 'all');
  s text := coalesce(nullif(p_sort, ''), 'newest');
begin
  perform private.lms_require_menu('lms-teach-ratings');
  if v not in ('all', 'attention') or s not in ('newest', 'oldest', 'lowest', 'highest') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(private.lms_rating_json(x.id) order by x.ord1, x.ord2)
    from (
      select r.id,
             case s when 'lowest' then r.rating when 'highest' then -r.rating else 0 end as ord1,
             case s when 'oldest' then extract(epoch from r.created_at) else -extract(epoch from r.created_at) end as ord2
      from public.lms_course_reviews r
      where r.creator_id = me and not r.is_deleted and r.status in ('approved', 'hidden')
        and (p_course is null or r.course_id = p_course)
        and (v = 'all' or (r.status = 'approved' and (r.rating <= 3 or not exists (
              select 1 from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted))))
      order by 2, 3
      limit 200
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Writes or edits the creator's one reply; either way it waits for approval.
create or replace function public.lms_teach_rating_reply(p_review uuid, p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.lms_course_reviews;
  clean text;
begin
  perform private.lms_require_menu('lms-teach-ratings');
  select * into r from public.lms_course_reviews where id = p_review and creator_id = auth.uid() and not is_deleted;
  if r.id is null or r.status <> 'approved' then
    raise exception 'Rating not found.' using errcode = 'P0002';
  end if;
  clean := private.lms_clean_text(p_reply, 'reply', 1, 2000);
  update public.lms_review_replies
  set reply = clean, status = 'pending', approved_by = null, approved_at = null, rejection_reason = null
  where review_id = r.id and not is_deleted;
  if not found then
    insert into public.lms_review_replies (review_id, creator_id, reply) values (r.id, r.creator_id, clean);
  end if;
  perform private.lms_audit('rating.replied', 'lms_course_review', r.id::text,
    format('Replied to a %s-star rating on "%s"', r.rating, (select c.title from public.lms_courses c where c.id = r.course_id)));
end;
$$;

-- Reports a live rating to the admin, once.
create or replace function public.lms_teach_rating_report(p_review uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.lms_course_reviews;
begin
  perform private.lms_require_menu('lms-teach-ratings');
  select * into r from public.lms_course_reviews where id = p_review and creator_id = auth.uid() and not is_deleted for update;
  if r.id is null or r.status <> 'approved' then
    raise exception 'Rating not found.' using errcode = 'P0002';
  end if;
  if r.reported_at is not null then
    raise exception 'You have already reported this rating.' using errcode = 'P0001';
  end if;
  update public.lms_course_reviews
  set report_reason = private.lms_clean_text(p_reason, 'reason', 5, 500), reported_at = now(),
      report_decided_at = null, report_decided_by = null
  where id = r.id;
  perform private.lms_audit('rating.reported', 'lms_course_review', r.id::text,
    format('Reported a %s-star rating on "%s"', r.rating, (select c.title from public.lms_courses c where c.id = r.course_id)));
end;
$$;

-- ── Admin: Ratings and reviews ──────────────────────────────────────────────

create or replace function public.lms_admin_rating_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-ratings');
  return private.lms_rating_stats(null, null) || jsonb_build_object(
    'waiting_ratings', (select count(*) from public.lms_course_reviews r where r.status = 'pending' and not r.is_deleted),
    'waiting_replies', (select count(*) from public.lms_review_replies p join public.lms_course_reviews r on r.id = p.review_id
                        where p.status = 'pending' and not p.is_deleted and not r.is_deleted),
    'reported', (select count(*) from public.lms_course_reviews r
                 where r.status = 'approved' and r.reported_at is not null and r.report_decided_at is null and not r.is_deleted),
    'hidden', (select count(*) from public.lms_course_reviews r where r.status = 'hidden' and not r.is_deleted),
    'no_reply', (select count(*) from public.lms_course_reviews r where r.status = 'approved' and not r.is_deleted
                   and not exists (select 1 from public.lms_review_replies p where p.review_id = r.id and not p.is_deleted))
  );
end;
$$;

-- Approvals: ratings and replies waiting, oldest first. p_kind: 'all' | 'ratings' | 'replies'.
create or replace function public.lms_admin_rating_queue(p_kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  k text := coalesce(nullif(p_kind, ''), 'all');
begin
  perform private.lms_require_menu('lms-admin-ratings');
  if k not in ('all', 'ratings', 'replies') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(x.item order by x.at)
    from (
      select r.created_at as at, jsonb_build_object('kind', 'rating') || private.lms_rating_json(r.id) as item
      from public.lms_course_reviews r
      where k in ('all', 'ratings') and r.status = 'pending' and not r.is_deleted
      union all
      select p.updated_at, jsonb_build_object('kind', 'reply', 'reply_id', p.id, 'reply_text', p.reply, 'reply_at', p.updated_at,
                                              'own', p.creator_id = auth.uid()) || private.lms_rating_json(r.id)
      from public.lms_review_replies p join public.lms_course_reviews r on r.id = p.review_id
      where k in ('all', 'replies') and p.status = 'pending' and not p.is_deleted and not r.is_deleted
      order by 1
      limit 200
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Approve, or reject with a reason (at least 5 characters, shown to its writer).
-- p_kind: 'rating' (p_id is the rating) | 'reply' (p_id is the reply).
create or replace function public.lms_admin_rating_decide(p_kind text, p_id uuid, p_approve boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  r public.lms_course_reviews;
  p public.lms_review_replies;
  title text;
begin
  perform private.lms_require_menu('lms-admin-ratings');
  if p_kind not in ('rating', 'reply') then
    raise exception 'Unknown kind.' using errcode = 'P0001';
  end if;
  if not coalesce(p_approve, false) then
    reason := private.lms_clean_text(reason, 'reason', 5, 500);
  elsif reason is not null then
    reason := null;
  end if;
  if p_kind = 'rating' then
    select * into r from public.lms_course_reviews where id = p_id and status = 'pending' and not is_deleted for update;
    if r.id is null then
      raise exception 'Nothing waiting with that id.' using errcode = 'P0002';
    end if;
    update public.lms_course_reviews
    set status = case when p_approve then 'approved' else 'rejected' end,
        approved_by = case when p_approve then auth.uid() end, approved_at = case when p_approve then now() end,
        rejection_reason = reason
    where id = r.id;
  else
    select * into p from public.lms_review_replies where id = p_id and status = 'pending' and not is_deleted for update;
    if p.id is null then
      raise exception 'Nothing waiting with that id.' using errcode = 'P0002';
    end if;
    if p.creator_id = auth.uid() and not private.lms_is_super_admin() then
      raise exception 'Someone else approves your own reply.' using errcode = '42501';
    end if;
    select * into r from public.lms_course_reviews where id = p.review_id;
    update public.lms_review_replies
    set status = case when p_approve then 'approved' else 'rejected' end,
        approved_by = case when p_approve then auth.uid() end, approved_at = case when p_approve then now() end,
        rejection_reason = reason
    where id = p.id;
  end if;
  select c.title into title from public.lms_courses c where c.id = r.course_id;
  perform private.lms_audit(
    'rating.' || p_kind || case when p_approve then '_approved' else '_rejected' end,
    'lms_course_review', r.id::text,
    format('%s %s on "%s"%s', case when p_approve then 'Approved' else 'Rejected' end,
           case when p_kind = 'rating' then format('a %s-star rating', r.rating) else 'a creator reply' end,
           title, case when reason is null then '' else ': ' || reason end));
end;
$$;

-- The Ratings tab. p_filter: 'all' | 'reported' | 'live' | 'hidden' | 'rejected' | 'pending'.
-- p_q looks in the rating, the learner, the course and the creator. Newest first, up to 200.
create or replace function public.lms_admin_rating_list(p_filter text, p_q text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  f text := coalesce(nullif(p_filter, ''), 'all');
  q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  perform private.lms_require_menu('lms-admin-ratings');
  if f not in ('all', 'reported', 'live', 'hidden', 'rejected', 'pending') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(private.lms_rating_json(x.id) order by x.created_at desc)
    from (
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
        and (q is null or r.review ilike '%' || q || '%' or c.title ilike '%' || q || '%'
             or private.lms_student_name(r.student_id) ilike '%' || q || '%'
             or private.lms_staff_name(r.creator_id) ilike '%' || q || '%')
      order by r.created_at desc
      limit 200
    ) x
  ), '[]'::jsonb);
end;
$$;

-- A reported rating: keep it (the report is closed) or hide it (it stops counting).
create or replace function public.lms_admin_rating_report_decide(p_id uuid, p_hide boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.lms_course_reviews;
begin
  perform private.lms_require_menu('lms-admin-ratings');
  select * into r from public.lms_course_reviews
  where id = p_id and status = 'approved' and reported_at is not null and report_decided_at is null and not is_deleted for update;
  if r.id is null then
    raise exception 'No such reported rating.' using errcode = 'P0002';
  end if;
  update public.lms_course_reviews
  set status = case when p_hide then 'hidden' else status end, report_decided_at = now(), report_decided_by = auth.uid()
  where id = r.id;
  perform private.lms_audit(case when p_hide then 'rating.report_hidden' else 'rating.report_kept' end,
    'lms_course_review', r.id::text,
    format('Report on a %s-star rating on "%s": %s', r.rating,
           (select c.title from public.lms_courses c where c.id = r.course_id), case when p_hide then 'hidden' else 'kept' end));
end;
$$;

-- Hides a live rating (p_hide true) or shows a hidden one again. A waiting report is decided too.
create or replace function public.lms_admin_rating_hide(p_id uuid, p_hide boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.lms_course_reviews;
begin
  perform private.lms_require_menu('lms-admin-ratings');
  select * into r from public.lms_course_reviews
  where id = p_id and not is_deleted and status = case when p_hide then 'approved' else 'hidden' end for update;
  if r.id is null then
    raise exception '%', case when p_hide then 'No such live rating.' else 'No such hidden rating.' end using errcode = 'P0002';
  end if;
  update public.lms_course_reviews
  set status = case when p_hide then 'hidden' else 'approved' end,
      report_decided_at = case when reported_at is not null and report_decided_at is null then now() else report_decided_at end,
      report_decided_by = case when reported_at is not null and report_decided_at is null then auth.uid() else report_decided_by end
  where id = r.id;
  perform private.lms_audit(case when p_hide then 'rating.hidden' else 'rating.shown' end, 'lms_course_review', r.id::text,
    format('%s a %s-star rating on "%s"', case when p_hide then 'Hid' else 'Showed again' end, r.rating,
           (select c.title from public.lms_courses c where c.id = r.course_id)));
end;
$$;

-- ── Creator: Discussions ────────────────────────────────────────────────────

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
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by c.title)
      from public.lms_courses c
      where c.creator_id = me and not c.is_deleted
        and exists (select 1 from public.lms_discussions d where d.course_id = c.id and d.parent_id is null and not d.is_deleted)
    ), '[]'::jsonb)
  );
end;
$$;

-- Questions on this creator's courses. p_status: 'waiting' | 'answered' | 'closed' | 'any';
-- p_sort: 'newest' | 'oldest'. p_q looks in the title, question, learner, course and lesson.
create or replace function public.lms_teach_discussion_list(p_status text, p_course uuid, p_q text, p_sort text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  st text := coalesce(nullif(p_status, ''), 'any');
  s text := coalesce(nullif(p_sort, ''), 'newest');
  q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  perform private.lms_require_menu('lms-teach-discussions');
  if st not in ('waiting', 'answered', 'closed', 'any') or s not in ('newest', 'oldest') then
    raise exception 'Unknown filter.' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', x.id, 'title', x.title, 'body', x.body, 'status', x.status, 'created_at', x.created_at, 'last_at', x.last_at,
      'student_name', x.student_name, 'pgs_code', x.pgs_code, 'course_id', x.course_id, 'course_title', x.course_title,
      'lesson_title', x.lesson_title, 'replies', x.replies, 'last_from', x.last_from
    ) order by case when s = 'oldest' then extract(epoch from x.last_at) else -extract(epoch from x.last_at) end)
    from (
      select d.id, d.title, d.body, d.status, d.created_at, d.course_id,
             coalesce((select max(r.created_at) from public.lms_discussions r where r.parent_id = d.id and not r.is_deleted), d.created_at) as last_at,
             private.lms_student_name(d.student_id) as student_name,
             (select p.pgs_code from public.profiles p where p.id = d.student_id) as pgs_code,
             c.title as course_title, l.title as lesson_title,
             (select count(*) from public.lms_discussions r where r.parent_id = d.id and not r.is_deleted) as replies,
             coalesce((select r.sender_kind from public.lms_discussions r where r.parent_id = d.id and not r.is_deleted
                       order by r.created_at desc limit 1), 'student') as last_from
      from public.lms_discussions d
      join public.lms_courses c on c.id = d.course_id
      left join public.lms_lessons l on l.id = d.lesson_id
      where d.creator_id = me and d.parent_id is null and not d.is_deleted
        and (p_course is null or d.course_id = p_course)
        and case st when 'waiting' then d.status = 'open' when 'answered' then d.status = 'answered'
                    when 'closed' then d.status = 'closed' else true end
        and (q is null or d.title ilike '%' || q || '%' or d.body ilike '%' || q || '%' or c.title ilike '%' || q || '%'
             or l.title ilike '%' || q || '%' or private.lms_student_name(d.student_id) ilike '%' || q || '%')
      limit 200
    ) x
  ), '[]'::jsonb);
end;
$$;

-- One question with its replies, oldest first, for the creator of its course.
create or replace function public.lms_teach_discussion_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  d public.lms_discussions;
begin
  perform private.lms_require_menu('lms-teach-discussions');
  select * into d from public.lms_discussions where id = p_id and parent_id is null and creator_id = auth.uid() and not is_deleted;
  if d.id is null then
    raise exception 'Question not found.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', d.id, 'title', d.title, 'body', d.body, 'status', d.status, 'created_at', d.created_at, 'answered_at', d.answered_at,
    'student_name', private.lms_student_name(d.student_id),
    'pgs_code', (select p.pgs_code from public.profiles p where p.id = d.student_id),
    'course_id', d.course_id, 'course_title', (select c.title from public.lms_courses c where c.id = d.course_id),
    'lesson_title', (select l.title from public.lms_lessons l where l.id = d.lesson_id),
    'creator_name', private.lms_staff_name(d.creator_id),
    'replies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'sender_kind', r.sender_kind, 'body', r.body, 'at', r.created_at,
        'name', case when r.sender_kind = 'creator' then private.lms_staff_name(r.creator_id) else private.lms_student_name(r.student_id) end
      ) order by r.created_at)
      from public.lms_discussions r where r.parent_id = d.id and not r.is_deleted
    ), '[]'::jsonb)
  );
end;
$$;

-- The creator's reply, stored under the question; the question is answered (and open again if closed).
create or replace function public.lms_teach_discussion_reply(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.lms_discussions;
begin
  perform private.lms_require_menu('lms-teach-discussions');
  select * into d from public.lms_discussions where id = p_id and parent_id is null and creator_id = auth.uid() and not is_deleted for update;
  if d.id is null then
    raise exception 'Question not found.' using errcode = 'P0002';
  end if;
  insert into public.lms_discussions (parent_id, course_id, lesson_id, student_id, creator_id, sender_kind, body)
  values (d.id, d.course_id, d.lesson_id, d.student_id, d.creator_id, 'creator', private.lms_clean_text(p_body, 'reply', 1, 5000));
  update public.lms_discussions set status = 'answered', answered_at = now() where id = d.id;
  perform private.lms_audit('discussion.replied', 'lms_discussion', d.id::text,
    format('Answered "%s" on "%s"', coalesce(d.title, left(d.body, 60)), (select c.title from public.lms_courses c where c.id = d.course_id)));
end;
$$;

-- Close a question (it leaves Waiting), or open it again.
create or replace function public.lms_teach_discussion_close(p_id uuid, p_close boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.lms_discussions;
begin
  perform private.lms_require_menu('lms-teach-discussions');
  select * into d from public.lms_discussions where id = p_id and parent_id is null and creator_id = auth.uid() and not is_deleted for update;
  if d.id is null then
    raise exception 'Question not found.' using errcode = 'P0002';
  end if;
  if p_close and d.status = 'closed' then
    raise exception 'This question is already closed.' using errcode = 'P0001';
  end if;
  if not p_close and d.status <> 'closed' then
    raise exception 'This question is not closed.' using errcode = 'P0001';
  end if;
  update public.lms_discussions
  set status = case when p_close then 'closed' when d.answered_at is not null then 'answered' else 'open' end
  where id = d.id;
  perform private.lms_audit(case when p_close then 'discussion.closed' else 'discussion.reopened' end, 'lms_discussion', d.id::text,
    format('%s "%s"', case when p_close then 'Closed' else 'Opened again' end, coalesce(d.title, left(d.body, 60))));
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_teach_rating_overview()',
    'public.lms_teach_rating_list(text, uuid, text)',
    'public.lms_teach_rating_reply(uuid, text)',
    'public.lms_teach_rating_report(uuid, text)',
    'public.lms_admin_rating_counts()',
    'public.lms_admin_rating_queue(text)',
    'public.lms_admin_rating_decide(text, uuid, boolean, text)',
    'public.lms_admin_rating_list(text, text)',
    'public.lms_admin_rating_report_decide(uuid, boolean)',
    'public.lms_admin_rating_hide(uuid, boolean)',
    'public.lms_teach_discussion_overview()',
    'public.lms_teach_discussion_list(text, uuid, text, text)',
    'public.lms_teach_discussion_detail(uuid)',
    'public.lms_teach_discussion_reply(uuid, text)',
    'public.lms_teach_discussion_close(uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

-- The overview's Ratings tile (Phase 4C) counts ratings and replies waiting, and open reports.
CREATE OR REPLACE FUNCTION public.lms_admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          ((select count(*) from public.lms_course_reviews r where not r.is_deleted and (r.status = 'pending'
            or (r.status = 'approved' and r.reported_at is not null and r.report_decided_at is null)))
          + (select count(*) from public.lms_review_replies p where p.status = 'pending' and not p.is_deleted)) end,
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
$function$;
