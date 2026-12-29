-- R1 · parent / guardian read-only Loopboard (owner 2026-12-29: "just seeing what's going on, like a static").
-- One security-definer reader, allowed only for an ACTIVE guardian of that student (same check as
-- guardian_student_summary). It returns the safe subset only:
--   columns (title, order) and per card: title, colour, due date, checklist done/total, document stage.
-- Never returned: card text, comments (visible or staff-only), file names or links, who moved what,
-- column rules. Later card states that are private (drafts, pending suggestions) must be filtered here too.

create or replace function public.guardian_student_board(p_student_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not private.is_active_guardian_for(p_student_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', bc.key,
    'title', bc.title,
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', t.title,
        'accent', t.accent,
        'due_at', t.due_at,
        'check_done', (select count(*) from public.student_task_checklist_items ci where ci.task_id = t.id and ci.done),
        'check_total', (select count(*) from public.student_task_checklist_items ci where ci.task_id = t.id),
        'doc_stage', case
          when t.document_requirement_id is null then 'none'
          else coalesce((
            select case d.qc_status
                     when 'approved' then 'approved'
                     when 'rejected' then 'changes_requested'
                     else 'in_review' end
              from public.student_documents d
             where d.requirement_id = t.document_requirement_id
               and d.student_id = p_student_id
               and d.archived_at is null and d.purged_at is null
             order by d.version desc
             limit 1), 'needed')
        end
      ) order by t.sort_order, t.created_at)
      from public.student_tasks t
      where t.student_id = p_student_id and t.column_id = bc.id
    ), '[]'::jsonb)
  ) order by bc.sort_order), '[]'::jsonb)
  into v_result
  from public.student_board_columns bc
  where bc.student_id = p_student_id;

  return jsonb_build_object('columns', v_result);
end;
$$;
revoke all on function public.guardian_student_board(uuid) from public, anon;
grant execute on function public.guardian_student_board(uuid) to authenticated;
