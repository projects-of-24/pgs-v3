-- Loopboard fix (found in B5 QC, 2026-12-29): the parent's "Progress overview" counted every card,
-- including staff-only drafts (B4) and the student's waiting suggestions (B3), so a parent could see
-- that hidden cards exist (counts only, never their content). Count live cards only, like
-- guardian_student_board. Everything else is unchanged from 20260818074055_guardian_portal_v1.sql.

create or replace function public.guardian_student_summary(p_student_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if not private.is_active_guardian_for(p_student_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select jsonb_build_object(
    -- Identity
    'student_id',    p.id,
    'full_name',     p.full_name,
    'pgs_code',      p.pgs_code,
    'study_level',   p.study_level,
    'pathway',       p.crm_stream,
    -- Premium: plan label only (read-only)
    'has_premium',   private.has_active_premium(p.id),
    -- Progress: column counts only (no task titles / bodies)
    'progress_columns', (
      select jsonb_agg(jsonb_build_object(
        'title', bc.title,
        'task_count', (
          select count(*) from public.student_tasks t
          where t.student_id = p.id and t.column_id = bc.id and t.status = 'live'
        )
      ) order by bc.sort_order)
      from public.student_board_columns bc
      where bc.student_id = p.id
    ),
    -- University journey: finalized/selected university names only
    'universities', (
      select jsonb_agg(jsonb_build_object(
        'name', u.name,
        'stage', su.stage
      ) order by su.sort_order)
      from public.student_university_selections su
      join public.universities u on u.id = su.university_id
      where su.student_id = p.id
        and su.stage in ('selected','application_started','applied','offer_received','finalized')
    ),
    -- Document requirements: status label only (no files, paths, scan flags)
    'documents', (
      select jsonb_agg(jsonb_build_object(
        'document_type', dr.document_type,
        'status', dr.status
      ) order by dr.sort_order)
      from public.student_document_requirements dr
      where dr.student_id = p.id
    )
  ) into v_result
  from public.profiles p
  where p.id = p_student_id;

  if v_result is null then
    raise exception 'student not found' using errcode = 'P0002';
  end if;

  return v_result;
end;
$$;

revoke all on function public.guardian_student_summary(uuid) from public, anon;
grant execute on function public.guardian_student_summary(uuid) to authenticated;
