-- Review history on the creator's course page, as OAS (Review.jsx ReviewHistory, 00380): every
-- step of every review request, newest first: submitted, withdrawn, picked up, approved, changes
-- asked for; when, who, which version and any note. lms_review_history already records each step
-- (20261205100000); this lets the course's creator (and LMS reviewers / course admins) read it.
create or replace function public.lms_course_review_history(p_course uuid)
returns table (action text, note text, at timestamptz, who text, version_no integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_creator uuid;
begin
  select c.creator_id into v_creator from public.lms_courses c where c.id = p_course and not c.is_deleted;
  if v_creator is null then
    raise exception 'Course not found.' using errcode = 'P0002';
  end if;
  if not ((v_creator = auth.uid() and private.has_lms_menu('lms-teach-courses'))
          or private.has_lms_menu('lms-admin-courses') or private.has_lms_menu('lms-admin-review')) then
    raise exception 'You do not have this LMS menu.' using errcode = '42501';
  end if;
  return query
  select h.action, nullif(btrim(coalesce(h.note, '')), ''), h.created_at, private.lms_staff_name(h.actor_id), v.version_no
  from public.lms_review_history h
  join public.lms_review_queue q on q.id = h.review_id and not q.is_deleted
  join public.lms_course_versions v on v.id = q.course_version_id
  where q.course_id = p_course and not h.is_deleted
  order by h.created_at desc, h.id desc
  limit 200;
end;
$$;
revoke all on function public.lms_course_review_history(uuid) from public, anon;
grant execute on function public.lms_course_review_history(uuid) to authenticated;
