-- R2b Loopboard: who the board's manager may ask to help (names only, for the request form).
-- Mentors cannot read other staff profiles (RLS), so this reader returns just id + display name
-- for the same people loopboard_request_access accepts (D5): active mentors, admins and super admins,
-- never read-only staff, never the assigned mentor, never the caller, never someone already
-- asked or helping. Only someone who manages the student's board may call it.
create or replace function public.loopboard_access_candidates(target_student uuid)
returns table (user_id uuid, person text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.can_manage_premium_student(target_student) then raise exception 'loopboard_not_found'; end if;
  return query
    select distinct sp.user_id, coalesce(nullif(trim(sp.display_name), ''), 'Staff')
    from public.staff_profiles sp
    join public.staff_role_assignments a on a.staff_user_id = sp.user_id and a.revoked_at is null
    join public.staff_roles r on r.id = a.role_id and r.key in ('mentor', 'admin', 'super_admin')
    where sp.status = 'active'
      and sp.user_id <> auth.uid()
      and not exists (select 1 from public.mentor_assignments m
                      where m.student_id = target_student and m.mentor_id = sp.user_id and m.status = 'active')
      and not exists (select 1 from public.loopboard_access_grants g
                      where g.student_id = target_student and g.grantee_id = sp.user_id
                        and (g.status = 'requested' or (g.status = 'active' and g.expires_at > now())))
    order by 2;
end;
$$;
revoke all on function public.loopboard_access_candidates(uuid) from public, anon;
grant execute on function public.loopboard_access_candidates(uuid) to authenticated;
