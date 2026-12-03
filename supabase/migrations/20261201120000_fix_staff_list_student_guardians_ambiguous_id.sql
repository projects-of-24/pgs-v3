-- Fix: staff_list_student_guardians failed for every authorized caller with
-- 42702 "column reference "id" is ambiguous". The RETURNS TABLE column `id` is
-- also a PL/pgSQL variable, so the unqualified `where id = p_student_id` in the
-- student existence check could mean either. Qualify it with a table alias.
-- Body is otherwise unchanged from 20260818074055_guardian_portal_v1.sql.

create or replace function public.staff_list_student_guardians(p_student_id uuid)
returns table(
  id                uuid,
  student_id        uuid,
  guardian_user_id  uuid,
  guardian_email    text,
  relationship_label text,
  status            text,
  invited_by        uuid,
  accepted_at       timestamptz,
  revoked_at        timestamptz,
  created_at        timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (
    private.has_staff_permission('student_workspace.read_all')
    or private.has_staff_permission('student_workspace.manage_all')
    or (
      private.has_staff_permission('student_workspace.read')
      and exists (
        select 1 from public.mentor_assignments ma
        where ma.student_id = p_student_id
          and ma.mentor_id = auth.uid()
          and ma.status = 'active'
      )
    )
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_student_id) then
    raise exception 'student not found' using errcode = 'P0002';
  end if;

  return query
    select
      r.id, r.student_id, r.guardian_user_id,
      r.guardian_email, r.relationship_label, r.status,
      r.invited_by, r.accepted_at, r.revoked_at, r.created_at
    from public.student_guardian_relationships r
    where r.student_id = p_student_id
    order by r.created_at desc;
end;
$$;
