-- The course preview as OAS's CoursePreviewPage: "Created by <teacher>", and "This course includes"
-- with the access learners get and the certificate, both from Admin → Completion and certificates
-- (access "teacher" means each course's own setting). Readable by the course's creator and by
-- staff who review or manage courses.

create or replace function public.lms_course_preview_facts(p_course uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.lms_courses%rowtype;
  r public.lms_completion_rules%rowtype;
  v_access text;
  v_months integer;
begin
  select * into c from public.lms_courses where id = p_course and not is_deleted;
  if not found then
    raise exception 'Course not found' using errcode = 'P0002';
  end if;
  if not (
    (c.creator_id = auth.uid() and private.has_lms_menu('lms-teach-courses'))
    or private.has_lms_menu('lms-admin-courses')
    or private.has_lms_menu('lms-admin-review')
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select * into r from public.lms_completion_rules where id = 1 and not is_deleted;
  if not found then
    v_access := c.access_type;
    v_months := c.access_months;
  elsif r.access_length = 'teacher' then
    v_access := c.access_type;
    v_months := c.access_months;
  else
    v_access := r.access_length;
    v_months := r.access_months;
  end if;

  return jsonb_build_object(
    'teacher_name', private.lms_staff_name(c.creator_id),
    'certificate', coalesce(r.certificate_enabled, true),
    'access', v_access,
    'access_months', case when v_access = 'fixed' then v_months end
  );
end;
$$;
revoke all on function public.lms_course_preview_facts(uuid) from public, anon;
grant execute on function public.lms_course_preview_facts(uuid) to authenticated;
