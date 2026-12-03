-- My courses as OAS's Teach → Courses cards: newest first, with what each card shows
-- (category · level · lessons · price, students · sales). Students are active enrolments;
-- sales stay 0 until checkout exists. Lessons and price come from the draft if there is one,
-- otherwise from the live version (what the creator is working on).

create or replace function public.lms_teach_course_cards()
returns table (
  id uuid, title text, status text, draft_status text, category text, level text,
  lessons integer, price numeric, is_free boolean, thumbnail_path text, students integer,
  sales numeric, created_at timestamptz, updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-teach-courses');
  return query
  select c.id, coalesce(v.title, c.title), c.status, d.status, k.name, l.name,
         (select count(*)::integer from public.lms_lessons x where x.course_version_id = v.id and not x.is_deleted),
         coalesce(v.price, c.price), coalesce(v.is_free, c.is_free), c.thumbnail_path,
         (select count(*)::integer from public.lms_enrolments e
          where e.course_id = c.id and not e.is_deleted and (e.access_ends_at is null or e.access_ends_at > now())),
         0::numeric, c.created_at, c.updated_at
  from public.lms_courses c
  left join public.lms_course_versions v on v.id = coalesce(c.draft_version_id, c.current_version_id)
  left join public.lms_course_versions d on d.id = c.draft_version_id
  left join public.lms_categories k on k.id = c.category_id
  left join public.lms_levels l on l.id = c.level_id
  where c.creator_id = auth.uid() and not c.is_deleted
  order by c.created_at desc, c.id desc
  limit 500;
end;
$$;
revoke all on function public.lms_teach_course_cards() from public, anon;
grant execute on function public.lms_teach_course_cards() to authenticated;
