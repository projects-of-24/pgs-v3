-- R5 · staff-only comments on Loopboard cards.
-- workspace_comments already has visibility ('student_visible' | 'staff_only') and RLS that hides
-- staff_only rows from the student (and refuses a student insert of staff_only). Only the polling
-- fingerprint (LB-5, security definer) still counted every comment, so a staff-only note made the
-- student's board refresh. This version counts only the comments the caller may read.

create or replace function public.loopboard_board_version(target_student uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare stamp text;
declare sees_staff boolean;
begin
  if auth.uid() is null or not private.can_access_premium_student(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  -- same rule as the workspace_comments select policy
  sees_staff := private.is_active_mentor(target_student) or private.is_privileged_staff();
  select md5(concat_ws('|',
    (select coalesce(string_agg(id::text || ':' || column_id::text || ':' || sort_order::text || ':' || updated_at::text || ':' || md5(title || coalesce(details, '') || accent), ',' order by id), '')
       from public.student_tasks where student_id = target_student),
    (select coalesce(string_agg(id::text || ':' || student_can_drop::text || ':' || title, ',' order by id), '')
       from public.student_board_columns where student_id = target_student),
    (select count(*) || ':' || coalesce(max(created_at)::text, '') from public.workspace_comments
      where student_id = target_student and task_id is not null
        and (visibility = 'student_visible' or sees_staff)),
    (select coalesce(string_agg(d.id::text || ':' || d.qc_status || ':' || d.scan_status || ':' || coalesce(d.reviewed_at::text, '') || ':' || coalesce(d.superseded_at::text, ''), ',' order by d.id), '')
       from public.student_documents d
       join public.student_document_requirements r on r.id = d.requirement_id
      where d.student_id = target_student and r.requirement_kind = 'task')
  )) into stamp;
  return stamp;
end;
$$;
revoke all on function public.loopboard_board_version(uuid) from public, anon;
grant execute on function public.loopboard_board_version(uuid) to authenticated;
