-- R2a Loopboard: fellow-mentor access grants (database only). Plan: docs/LOOPBOARD-R2-R4-PLAN.md.
-- Owner decisions 2026-12-29 ("all recommended"):
--   * A grant opens ONE student's Loopboard only. The Premium-wide helpers
--     (can_access_premium_student, is_active_mentor, can_manage_premium_student) are NOT changed, so a
--     grant never opens documents, requirements, notes, the Premium profile or the general thread.
--   * view (default) or edit; 30 days default, 90 max; expiry checked on every read.
--   * edit = cards, checklist, card comments, moves, drafts, templates. NOT column rules, NOT document
--     review, NOT making document slots (D1). Fellows never open card files (D2).
--   * Super admin decides (new permission loopboard.access.approve); their own requests auto-approve (D3).
--   * Fellows = active mentors and admins, never read-only staff (D5).
--   * Who asks = the student's assigned mentor or manage_all staff (D6).

insert into public.staff_permissions(key, label, domain, description) values
  ('loopboard.access.approve', 'Approve Loopboard access', 'loopboard',
   'Approve, decline and revoke fellow-mentor access to a student''s Loopboard.')
on conflict (key) do update set label = excluded.label, domain = excluded.domain, description = excluded.description;

insert into public.staff_role_permissions(role_id, permission_id)
select role.id, permission.id
from public.staff_roles role
join public.staff_permissions permission on permission.key = 'loopboard.access.approve'
where role.key = 'super_admin'
on conflict do nothing;

-- 1. Grants ----------------------------------------------------------------------------------
create table if not exists public.loopboard_access_grants (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  grantee_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  level text not null default 'view' check (level in ('view', 'edit')),
  status text not null default 'requested' check (status in ('requested', 'active', 'declined', 'revoked', 'expired')),
  days integer not null default 30 check (days between 1 and 90),
  reason text not null check (char_length(trim(reason)) between 1 and 500),
  requested_by uuid not null references auth.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete restrict,
  decided_at timestamptz,
  expires_at timestamptz,
  revoked_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  constraint loopboard_access_grants_active_check check (
    status <> 'active' or (decided_at is not null and expires_at is not null
                           and expires_at <= decided_at + interval '90 days')),
  constraint loopboard_access_grants_revoked_check check (
    (status = 'revoked') = (revoked_at is not null and revoked_by is not null))
);
create unique index if not exists loopboard_access_grants_open_uidx
  on public.loopboard_access_grants (student_id, grantee_id) where status in ('requested', 'active');
create index if not exists loopboard_access_grants_grantee_idx
  on public.loopboard_access_grants (grantee_id, status, expires_at);

alter table public.loopboard_access_grants enable row level security;
-- No direct writes: every change goes through the RPCs below. Reads: the people involved.
drop policy if exists "involved staff read loopboard grants" on public.loopboard_access_grants;
create policy "involved staff read loopboard grants" on public.loopboard_access_grants
  for select to authenticated
  using (grantee_id = auth.uid() or requested_by = auth.uid()
         or private.has_staff_permission('loopboard.access.approve')
         or private.can_manage_premium_student(student_id));
revoke all on public.loopboard_access_grants from anon;
revoke insert, update, delete on public.loopboard_access_grants from authenticated;
grant select on public.loopboard_access_grants to authenticated;

-- 2. Loopboard-only access helpers -------------------------------------------------------------
-- The caller's live grant level on this student's board: 'view', 'edit' or null.
create or replace function private.loopboard_grant_level(target_student uuid)
returns text language sql stable security definer set search_path = '' as $$
  select g.level
  from public.loopboard_access_grants g
  join public.staff_profiles sp on sp.user_id = g.grantee_id and sp.status = 'active'
  where g.student_id = target_student
    and g.grantee_id = auth.uid()
    and g.status = 'active'
    and g.expires_at > now()
    and private.has_staff_permission('student_workspace.read')
  order by case g.level when 'edit' then 1 else 2 end
  limit 1
$$;
revoke all on function private.loopboard_grant_level(uuid) from public, anon;
grant execute on function private.loopboard_grant_level(uuid) to authenticated;

create or replace function private.loopboard_can_read(target_student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.can_access_premium_student(target_student), false)
      or coalesce(private.has_active_premium(target_student) and private.loopboard_grant_level(target_student) is not null, false)
$$;
revoke all on function private.loopboard_can_read(uuid) from public, anon;
grant execute on function private.loopboard_can_read(uuid) to authenticated;

create or replace function private.loopboard_can_write(target_student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  -- coalesce: never NULL. A NULL here would read as "not refused" in callers like the move RPC.
  select coalesce(private.can_manage_premium_student(target_student), false)
      or coalesce(private.has_active_premium(target_student) and private.loopboard_grant_level(target_student) = 'edit', false)
$$;
revoke all on function private.loopboard_can_write(uuid) from public, anon;
grant execute on function private.loopboard_can_write(uuid) to authenticated;

-- Fellows are staff: they see drafts and staff-only card notes like the mentor.
create or replace function private.loopboard_sees_drafts(target_student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_active_mentor(target_student), false) or coalesce(private.is_privileged_staff(), false)
      or private.loopboard_grant_level(target_student) is not null
$$;

-- 3. Loopboard policies switch to the Loopboard helpers ----------------------------------------
drop policy if exists "authorized users read shared student tasks" on public.student_tasks;
create policy "authorized users read shared student tasks" on public.student_tasks
  for select to authenticated
  using (private.loopboard_can_read(student_id)
         and (status <> 'draft' or private.loopboard_sees_drafts(student_id)));
drop policy if exists "staff manage shared student tasks" on public.student_tasks;
create policy "staff manage shared student tasks" on public.student_tasks
  for all to authenticated
  using (private.loopboard_can_write(student_id))
  with check (private.loopboard_can_write(student_id));

drop policy if exists "authorized users read board columns" on public.student_board_columns;
create policy "authorized users read board columns" on public.student_board_columns
  for select to authenticated using (private.loopboard_can_read(student_id));
-- "staff manage board columns" (column rules) stays can_manage_premium_student: fellows never change rules.

drop policy if exists "read checklist of accessible board" on public.student_task_checklist_items;
create policy "read checklist of accessible board" on public.student_task_checklist_items
  for select to authenticated
  using (private.loopboard_can_read(student_id)
         and (private.loopboard_sees_drafts(student_id)
              or exists (select 1 from public.student_tasks t where t.id = task_id and t.status <> 'draft')));
drop policy if exists "staff manage checklist" on public.student_task_checklist_items;
create policy "staff manage checklist" on public.student_task_checklist_items
  for all to authenticated
  using (private.loopboard_can_write(student_id))
  with check (private.loopboard_can_write(student_id));

-- Card comments only (task_id set). The general workspace thread keeps its own policies.
drop policy if exists "loopboard fellows read card comments" on public.workspace_comments;
create policy "loopboard fellows read card comments" on public.workspace_comments
  for select to authenticated
  using (task_id is not null and private.has_active_premium(student_id)
         and private.loopboard_grant_level(student_id) is not null);
drop policy if exists "loopboard fellows add card comments" on public.workspace_comments;
create policy "loopboard fellows add card comments" on public.workspace_comments
  for insert to authenticated
  with check (author_id = auth.uid() and task_id is not null and private.has_active_premium(student_id)
              and private.loopboard_grant_level(student_id) = 'edit');

-- A fellow with edit may not attach or detach a document slot by writing the row directly (D1).
create or replace function private.loopboard_fellow_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and (case when tg_op = 'INSERT' then new.document_requirement_id is not null
               else new.document_requirement_id is distinct from old.document_requirement_id end)
     and not private.can_manage_premium_student(new.student_id)
     and pg_trigger_depth() = 1 then
    raise exception 'loopboard_not_found';
  end if;
  return new;
end;
$$;
revoke all on function private.loopboard_fellow_guard() from public, anon, authenticated;
drop trigger if exists loopboard_fellow_guard on public.student_tasks;
create trigger loopboard_fellow_guard
  before insert or update of document_requirement_id on public.student_tasks
  for each row execute function private.loopboard_fellow_guard();

-- 4. Grant lifecycle ----------------------------------------------------------------------------
create or replace function private.loopboard_grant_notify(target_user uuid, grant_row public.loopboard_access_grants, kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare label text;
begin
  select coalesce(nullif(trim(p.full_name), ''), p.pgs_code, 'a student') into label from public.profiles p where p.id = grant_row.student_id;
  perform private.enqueue_staff_notification(
    target_user,
    'loopboard.access.' || kind,
    case kind
      when 'requested' then 'Loopboard access request'
      when 'approved' then 'Loopboard access approved'
      when 'declined' then 'Loopboard access declined'
      else 'Loopboard access ended' end,
    left(case kind
      when 'requested' then 'Access to ' || label || '''s Loopboard (' || grant_row.level || ', ' || grant_row.days || ' days): ' || grant_row.reason
      when 'approved' then 'Access to ' || label || '''s Loopboard (' || grant_row.level || ') until ' || to_char(grant_row.expires_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || '.'
      when 'declined' then 'Access to ' || label || '''s Loopboard was declined.'
      else 'Access to ' || label || '''s Loopboard has ended.' end, 2000),
    grant_row.student_id, 'loopboard_access_grant', grant_row.id::text,
    case kind when 'requested' then '/ops/notifications' else '/ops/students/' || grant_row.student_id::text end,
    'loopboard-access:' || kind || ':' || grant_row.id::text || ':' || target_user::text);
end;
$$;
revoke all on function private.loopboard_grant_notify(uuid, public.loopboard_access_grants, text) from public, anon, authenticated;

create or replace function private.loopboard_grant_audit(grant_row public.loopboard_access_grants, kind text)
returns void language sql security definer set search_path = '' as $$
  select private.write_audit_event(
    'loopboard.access.' || kind, auth.uid(), 'loopboard_access_grant', grant_row.id::text, 'succeeded', 'loopboard',
    jsonb_build_object('student_id', grant_row.student_id, 'grantee_id', grant_row.grantee_id,
                       'level', grant_row.level, 'days', grant_row.days, 'expires_at', grant_row.expires_at), null)::text
$$;
revoke all on function private.loopboard_grant_audit(public.loopboard_access_grants, text) from public, anon, authenticated;

create or replace function public.loopboard_request_access(
  target_student uuid, target_grantee uuid, target_level text default 'view', target_days integer default 30, target_reason text default ''
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  row_out public.loopboard_access_grants%rowtype;
  approver record;
  clean_reason text := trim(coalesce(target_reason, ''));
begin
  if actor is null or not private.can_manage_premium_student(target_student) then raise exception 'loopboard_not_found'; end if;
  if target_level not in ('view', 'edit') or target_days is null or target_days not between 1 and 90
     or char_length(clean_reason) not between 1 and 500 then
    raise exception 'loopboard_bad_access_request';
  end if;
  -- D5: active mentors and admins (and super admins), never read-only staff; not the assigned mentor.
  if not exists (
    select 1 from public.staff_profiles sp
    join public.staff_role_assignments a on a.staff_user_id = sp.user_id and a.revoked_at is null
    join public.staff_roles r on r.id = a.role_id
    where sp.user_id = target_grantee and sp.status = 'active' and r.key in ('mentor', 'admin', 'super_admin')
  ) or exists (
    select 1 from public.mentor_assignments m where m.student_id = target_student and m.mentor_id = target_grantee and m.status = 'active'
  ) then
    raise exception 'loopboard_bad_grantee';
  end if;
  -- An old grant that ran out no longer blocks a new request.
  update public.loopboard_access_grants set status = 'expired'
   where student_id = target_student and grantee_id = target_grantee and status = 'active' and expires_at <= now();
  if exists (select 1 from public.loopboard_access_grants
             where student_id = target_student and grantee_id = target_grantee and status in ('requested', 'active')) then
    raise exception 'loopboard_access_exists';
  end if;

  insert into public.loopboard_access_grants(student_id, grantee_id, level, days, reason, requested_by)
  values (target_student, target_grantee, target_level, target_days, clean_reason, actor)
  returning * into row_out;
  perform private.loopboard_grant_audit(row_out, 'requested');

  if private.has_staff_permission('loopboard.access.approve') then
    -- D3: a super admin's own request is approved at once (audited as approved too).
    update public.loopboard_access_grants
       set status = 'active', decided_by = actor, decided_at = now(), expires_at = now() + make_interval(days => target_days)
     where id = row_out.id returning * into row_out;
    perform private.loopboard_grant_audit(row_out, 'approved');
    perform private.loopboard_grant_notify(row_out.grantee_id, row_out, 'approved');
  else
    for approver in
      select distinct a.staff_user_id as uid
      from public.staff_role_assignments a
      join public.staff_role_permissions rp on rp.role_id = a.role_id
      join public.staff_permissions p on p.id = rp.permission_id and p.key = 'loopboard.access.approve'
      join public.staff_profiles sp on sp.user_id = a.staff_user_id and sp.status = 'active'
      where a.revoked_at is null
    loop
      perform private.loopboard_grant_notify(approver.uid, row_out, 'requested');
    end loop;
  end if;
  return row_out.id;
end;
$$;
revoke all on function public.loopboard_request_access(uuid, uuid, text, integer, text) from public, anon;
grant execute on function public.loopboard_request_access(uuid, uuid, text, integer, text) to authenticated;

create or replace function public.loopboard_decide_access(
  target_grant uuid, approve boolean, target_level text default null, target_days integer default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  g public.loopboard_access_grants%rowtype;
  final_level text;
  final_days integer;
begin
  if actor is null or not private.has_staff_permission('loopboard.access.approve') then raise exception 'loopboard_not_found'; end if;
  select * into g from public.loopboard_access_grants where id = target_grant for update;
  if g.id is null or g.status <> 'requested' then raise exception 'loopboard_not_found'; end if;
  if not approve then
    update public.loopboard_access_grants set status = 'declined', decided_by = actor, decided_at = now()
     where id = g.id returning * into g;
    perform private.loopboard_grant_audit(g, 'declined');
    perform private.loopboard_grant_notify(g.requested_by, g, 'declined');
    return;
  end if;
  -- The approver may lower the level or the days, never raise them above what was asked (or 90).
  final_level := case when g.level = 'edit' and target_level = 'view' then 'view' else g.level end;
  final_days := least(g.days, coalesce(target_days, g.days));
  if final_days < 1 then raise exception 'loopboard_bad_access_request'; end if;
  update public.loopboard_access_grants
     set status = 'active', level = final_level, days = final_days, decided_by = actor, decided_at = now(),
         expires_at = now() + make_interval(days => final_days)
   where id = g.id returning * into g;
  perform private.loopboard_grant_audit(g, 'approved');
  perform private.loopboard_grant_notify(g.grantee_id, g, 'approved');
  if g.requested_by <> g.grantee_id then perform private.loopboard_grant_notify(g.requested_by, g, 'approved'); end if;
end;
$$;
revoke all on function public.loopboard_decide_access(uuid, boolean, text, integer) from public, anon;
grant execute on function public.loopboard_decide_access(uuid, boolean, text, integer) to authenticated;

create or replace function public.loopboard_revoke_access(target_grant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  g public.loopboard_access_grants%rowtype;
begin
  select * into g from public.loopboard_access_grants where id = target_grant for update;
  if actor is null or g.id is null or g.status not in ('requested', 'active')
     or not (private.has_staff_permission('loopboard.access.approve') or g.requested_by = actor
             or g.grantee_id = actor or private.can_manage_premium_student(g.student_id)) then
    raise exception 'loopboard_not_found';
  end if;
  update public.loopboard_access_grants set status = 'revoked', revoked_by = actor, revoked_at = now()
   where id = g.id returning * into g;
  perform private.loopboard_grant_audit(g, 'revoked');
  if g.grantee_id <> actor then perform private.loopboard_grant_notify(g.grantee_id, g, 'revoked'); end if;
end;
$$;
revoke all on function public.loopboard_revoke_access(uuid) from public, anon;
grant execute on function public.loopboard_revoke_access(uuid) to authenticated;

-- 5. Readers for the R2b screens (names only; no emails, no roles) -------------------------------
-- Who can see this board besides the student. Student and fellows: live grants only, no reasons (D4).
-- Assigned mentor / manage_all / approvers: everything open plus the request reasons.
create or replace function public.loopboard_access_people(target_student uuid)
returns table (grant_id uuid, person text, level text, status text, expires_at timestamptz,
               requested_by_name text, reason text, requested_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare full_view boolean;
begin
  if auth.uid() is null or not private.loopboard_can_read(target_student) then raise exception 'loopboard_not_found'; end if;
  full_view := private.can_manage_premium_student(target_student) or private.has_staff_permission('loopboard.access.approve');
  return query
    select g.id, coalesce(nullif(trim(sp.display_name), ''), 'Staff'), g.level, g.status, g.expires_at,
           case when full_view then coalesce(nullif(trim(rq.display_name), ''), 'Staff') end,
           case when full_view then g.reason end,
           g.requested_at
    from public.loopboard_access_grants g
    join public.staff_profiles sp on sp.user_id = g.grantee_id
    left join public.staff_profiles rq on rq.user_id = g.requested_by
    where g.student_id = target_student
      and ((g.status = 'active' and g.expires_at > now()) or (full_view and g.status = 'requested'))
    order by g.status, g.requested_at;
end;
$$;
revoke all on function public.loopboard_access_people(uuid) from public, anon;
grant execute on function public.loopboard_access_people(uuid) to authenticated;

-- Super admin queue: every open request and live grant across students.
create or replace function public.loopboard_access_queue()
returns table (grant_id uuid, student_id uuid, student_name text, person text, level text, days integer,
               status text, reason text, requested_by_name text, requested_at timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_staff_permission('loopboard.access.approve') then raise exception 'loopboard_not_found'; end if;
  return query
    select g.id, g.student_id, coalesce(nullif(trim(p.full_name), ''), p.pgs_code, 'Student'),
           coalesce(nullif(trim(sp.display_name), ''), 'Staff'), g.level, g.days, g.status, g.reason,
           coalesce(nullif(trim(rq.display_name), ''), 'Staff'), g.requested_at, g.expires_at
    from public.loopboard_access_grants g
    join public.profiles p on p.id = g.student_id
    join public.staff_profiles sp on sp.user_id = g.grantee_id
    left join public.staff_profiles rq on rq.user_id = g.requested_by
    where g.status = 'requested' or (g.status = 'active' and g.expires_at > now())
    order by case g.status when 'requested' then 0 else 1 end, g.requested_at;
end;
$$;
revoke all on function public.loopboard_access_queue() from public, anon;
grant execute on function public.loopboard_access_queue() to authenticated;

-- A fellow's "Shared with you" list.
create or replace function public.loopboard_shared_with_me()
returns table (grant_id uuid, student_id uuid, student_name text, level text, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.id, g.student_id, coalesce(nullif(trim(p.full_name), ''), p.pgs_code, 'Student'), g.level, g.expires_at
  from public.loopboard_access_grants g
  join public.profiles p on p.id = g.student_id
  where g.grantee_id = auth.uid() and g.status = 'active' and g.expires_at > now()
    and private.has_active_premium(g.student_id)
  order by g.expires_at
$$;
revoke all on function public.loopboard_shared_with_me() from public, anon;
grant execute on function public.loopboard_shared_with_me() to authenticated;

-- Card document progress without files (D2): version, state and dates only. No file name, no path.
create or replace function public.loopboard_card_documents(target_student uuid)
returns table (requirement_id uuid, version integer, qc_status text, scan_status text,
               uploaded_at timestamptz, reviewed_at timestamptz, superseded_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.loopboard_can_read(target_student) then raise exception 'loopboard_not_found'; end if;
  return query
    select d.requirement_id, d.version, d.qc_status, d.scan_status, d.uploaded_at, d.reviewed_at, d.superseded_at
    from public.student_documents d
    join public.student_tasks t on t.document_requirement_id = d.requirement_id and t.student_id = target_student
    where d.student_id = target_student and d.archived_at is null and d.purged_at is null
      and (t.status <> 'draft' or private.loopboard_sees_drafts(target_student))
    order by d.requirement_id, d.version;
end;
$$;
revoke all on function public.loopboard_card_documents(uuid) from public, anon;
grant execute on function public.loopboard_card_documents(uuid) to authenticated;

-- 6. Existing Loopboard RPCs: same bodies, access check now Loopboard-aware ----------------------
-- loopboard_move_task: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_move_task(
  target_task uuid,
  target_column uuid,
  target_index integer default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  task_row public.student_tasks%rowtype;
  source_col public.student_board_columns%rowtype;
  dest_col public.student_board_columns%rowtype;
  staff_actor boolean;
begin
  if actor is null then raise exception 'loopboard_not_found'; end if;
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null then raise exception 'loopboard_not_found'; end if;
  staff_actor := private.loopboard_can_write(task_row.student_id);
  if not staff_actor
    and not (task_row.student_id = actor and private.has_active_premium(actor)) then
    raise exception 'loopboard_not_found';
  end if;
  if not staff_actor and task_row.status = 'draft' then raise exception 'loopboard_not_found'; end if;
  if not staff_actor and task_row.status = 'suggested' then raise exception 'loopboard_card_not_live'; end if;
  select * into dest_col from public.student_board_columns
  where id = target_column and student_id = task_row.student_id;
  if dest_col.id is null then raise exception 'loopboard_not_found'; end if;
  if not staff_actor then
    select * into source_col from public.student_board_columns where id = task_row.column_id;
    if not (coalesce(source_col.student_can_drop, false) and dest_col.student_can_drop) then
      raise exception 'loopboard_column_locked';
    end if;
  end if;
  perform private.loopboard_place_task(task_row.id, dest_col.id, target_index, actor);
end;
$$;
revoke all on function public.loopboard_move_task(uuid, uuid, integer) from public, anon;
grant execute on function public.loopboard_move_task(uuid, uuid, integer) to authenticated;

-- loopboard_toggle_check: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_toggle_check(target_item uuid, mark_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  item public.student_task_checklist_items%rowtype;
begin
  if actor is null or mark_done is null then raise exception 'loopboard_not_found'; end if;
  select * into item from public.student_task_checklist_items where id = target_item for update;
  if item.id is null then raise exception 'loopboard_not_found'; end if;
  if not private.loopboard_can_write(item.student_id)
     and not (item.student_id = actor and private.has_active_premium(actor)
              and exists (select 1 from public.student_tasks t where t.id = item.task_id and t.status = 'live')) then
    raise exception 'loopboard_not_found';
  end if;
  if item.done = mark_done then return; end if;
  update public.student_task_checklist_items
     set done = mark_done,
         done_at = case when mark_done then now() else null end,
         done_by = case when mark_done then actor else null end
   where id = item.id;
end;
$$;
revoke all on function public.loopboard_toggle_check(uuid, boolean) from public, anon;
grant execute on function public.loopboard_toggle_check(uuid, boolean) to authenticated;

-- loopboard_set_card_live: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_set_card_live(target_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare task_row public.student_tasks%rowtype;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or not private.loopboard_can_write(task_row.student_id) then
    raise exception 'loopboard_not_found';
  end if;
  if task_row.status = 'live' then return; end if;
  update public.student_tasks
     set status = 'live', document_on_publish = false, updated_by = auth.uid(), updated_at = now()
   where id = task_row.id;
  -- The document slot is made by the student's assigned mentor or manage_all staff only (D1); a fellow's
  -- publish leaves document_on_publish set so the mentor's next publish/mark makes it.
  if task_row.document_on_publish and task_row.document_requirement_id is null
     and private.can_manage_premium_student(task_row.student_id) then
    perform public.loopboard_set_task_document(task_row.id, true);
  elsif task_row.document_on_publish then
    update public.student_tasks set document_on_publish = true where id = task_row.id;
  end if;
end;
$$;
revoke all on function public.loopboard_set_card_live(uuid) from public, anon;
grant execute on function public.loopboard_set_card_live(uuid) to authenticated;

-- loopboard_decline_suggestion: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_decline_suggestion(target_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare task_row public.student_tasks%rowtype;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or task_row.status <> 'suggested'
     or not private.loopboard_can_write(task_row.student_id) then
    raise exception 'loopboard_not_found';
  end if;
  delete from public.student_tasks where id = task_row.id;
  insert into public.notifications(student_id, event_type, title, section, reference_type, reference_id, destination_path)
  values (task_row.student_id, 'task_change', left('Your mentor declined your suggested card "' || task_row.title || '"', 180),
          'premium', 'student_tasks', task_row.id::text, '/feed_track_progress');
end;
$$;
revoke all on function public.loopboard_decline_suggestion(uuid) from public, anon;
grant execute on function public.loopboard_decline_suggestion(uuid) to authenticated;

-- loopboard_apply_template: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_apply_template(target_student uuid, target_template uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  start_col uuid;
  next_sort integer;
  tpl public.loopboard_templates%rowtype;
  card record;
  new_id uuid;
  made integer := 0;
begin
  if actor is null or not private.loopboard_can_write(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  select * into tpl from public.loopboard_templates where id = target_template and archived_at is null;
  if tpl.id is null then raise exception 'loopboard_not_found'; end if;
  select id into start_col from public.student_board_columns where student_id = target_student and key = 'journey_map';
  if start_col is null then raise exception 'loopboard_not_found'; end if;
  select coalesce(max(sort_order), 0) into next_sort from public.student_tasks where column_id = start_col;

  for card in
    select * from public.loopboard_template_cards where template_id = tpl.id order by sort_order, created_at
  loop
    next_sort := next_sort + 1000;
    insert into public.student_tasks(student_id, column_id, title, details, accent, sort_order, status,
                                     document_on_publish, created_by, updated_by)
    values (target_student, start_col, card.title, card.details, card.accent, next_sort, 'draft',
            card.needs_document, actor, actor)
    returning id into new_id;
    insert into public.student_task_checklist_items(task_id, student_id, body, sort_order, created_by)
    select new_id, target_student, line, n::integer, actor
    from unnest(card.checklist) with ordinality as l(line, n);
    made := made + 1;
  end loop;

  perform private.write_audit_event(
    'loopboard.template.applied', actor, 'loopboard_template', tpl.id::text, 'succeeded', 'loopboard',
    jsonb_build_object('student_id', target_student, 'cards', made), null);
  return made;
end;
$$;
revoke all on function public.loopboard_apply_template(uuid, uuid) from public, anon;
grant execute on function public.loopboard_apply_template(uuid, uuid) to authenticated;

-- loopboard_task_moves: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_task_moves(target_student uuid)
returns table (event_id uuid, task_id uuid, from_key text, to_key text, reason text, mover text, moved_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare sees boolean;
begin
  if auth.uid() is null or not private.loopboard_can_read(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  sees := private.loopboard_sees_drafts(target_student);
  return query
    select a.id, t.id, a.metadata->>'from', a.metadata->>'to', a.metadata->>'reason',
      case
        when a.metadata->>'reason' in ('submitted', 'approved') then 'system'
        when a.actor_user_id = target_student then 'student'
        else 'mentor'
      end,
      a.occurred_at
    from public.student_tasks t
    join public.audit_events a
      on a.target_type = 'student_task' and a.target_id = t.id::text and a.event_type = 'loopboard.task.moved'
    where t.student_id = target_student
      and a.metadata->>'student_id' = target_student::text
      and (t.status <> 'draft' or sees)
    order by a.occurred_at;
end;
$$;
revoke all on function public.loopboard_task_moves(uuid) from public, anon;
grant execute on function public.loopboard_task_moves(uuid) to authenticated;

-- loopboard_board_version: same body as before, access check now Loopboard-aware (R2a).
create or replace function public.loopboard_board_version(target_student uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare stamp text;
declare sees_staff boolean;
begin
  if auth.uid() is null or not private.loopboard_can_read(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  sees_staff := private.loopboard_sees_drafts(target_student);
  select md5(concat_ws('|',
    (select coalesce(string_agg(id::text || ':' || column_id::text || ':' || sort_order::text || ':' || updated_at::text || ':' || status || ':' || md5(title || coalesce(details, '') || accent), ',' order by id), '')
       from public.student_tasks where student_id = target_student and (status <> 'draft' or sees_staff)),
    (select coalesce(string_agg(id::text || ':' || student_can_drop::text || ':' || title, ',' order by id), '')
       from public.student_board_columns where student_id = target_student),
    (select count(*) || ':' || coalesce(max(created_at)::text, '') from public.workspace_comments
      where student_id = target_student and task_id is not null
        and (visibility = 'student_visible' or sees_staff)),
    (select coalesce(string_agg(d.id::text || ':' || d.qc_status || ':' || d.scan_status || ':' || coalesce(d.reviewed_at::text, '') || ':' || coalesce(d.superseded_at::text, ''), ',' order by d.id), '')
       from public.student_documents d
       join public.student_document_requirements r on r.id = d.requirement_id
      where d.student_id = target_student and r.requirement_kind = 'task'),
    (select coalesce(string_agg(ci.id::text || ':' || ci.done::text || ':' || ci.updated_at::text, ',' order by ci.id), '')
       from public.student_task_checklist_items ci
       join public.student_tasks t on t.id = ci.task_id
      where ci.student_id = target_student and (t.status <> 'draft' or sees_staff))
  )) into stamp;
  return stamp;
end;
$$;
revoke all on function public.loopboard_board_version(uuid) from public, anon;
grant execute on function public.loopboard_board_version(uuid) to authenticated;
