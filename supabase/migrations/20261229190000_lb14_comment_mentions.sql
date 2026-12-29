-- R3 Loopboard: @mentions in a card's thread.
-- The browser sends the ids picked from loopboard_mentionable (names only); the database re-checks each.
-- A mention never gives access: someone who can't see the board is saved as 'waiting_access' and is
-- told only after a super admin approves their Loopboard access. Declined → stays silent.

-- 1. One more safe staff notification link: the Loopboard board and the access queue -----------------
create or replace function private.staff_notification_destination_is_safe(target_path text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select target_path is null
    or target_path ~ '^/ops/(work|students|notifications)([/?#].*)?$'
    or target_path ~ '^/workspace/loopboard(/access|\?student=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$'
$$;
revoke all on function private.staff_notification_destination_is_safe(text)
  from public, anon, authenticated;

-- Access notifications now open the board (a fellow gets 404 on /ops/students) or the queue.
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
    case kind
      when 'requested' then '/workspace/loopboard/access'
      when 'revoked' then '/ops/notifications'
      else '/workspace/loopboard?student=' || grant_row.student_id::text end,
    'loopboard-access:' || kind || ':' || grant_row.id::text || ':' || target_user::text);
end;
$$;
revoke all on function private.loopboard_grant_notify(uuid, public.loopboard_access_grants, text) from public, anon, authenticated;

-- 2. Table ---------------------------------------------------------------------------------------------
create table if not exists public.loopboard_comment_mentions (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.workspace_comments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  mentioned_user_id uuid not null references auth.users(id) on delete cascade,
  -- display name at the time of the mention, so readers never need the staff directory
  person text not null check (char_length(person) between 1 and 120),
  state text not null check (state in ('notified', 'waiting_access')),
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (comment_id, mentioned_user_id)
);
create index if not exists loopboard_comment_mentions_waiting_idx
  on public.loopboard_comment_mentions(student_id, mentioned_user_id) where state = 'waiting_access';
alter table public.loopboard_comment_mentions enable row level security;
revoke all on public.loopboard_comment_mentions from anon, authenticated;
grant select on public.loopboard_comment_mentions to authenticated;
-- Whoever can read the comment (its own RLS: staff-only notes, drafts, fellows) can read its mentions.
drop policy if exists "read mentions of readable comments" on public.loopboard_comment_mentions;
create policy "read mentions of readable comments" on public.loopboard_comment_mentions
  for select to authenticated
  using (exists (select 1 from public.workspace_comments c where c.id = comment_id));

-- 3. Can this (other) person see the board? Mirrors loopboard_can_read for a given user. --------------
create or replace function private.loopboard_staff_has_permission(target_user uuid, permission_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_profiles sp
    join public.staff_role_assignments a on a.staff_user_id = sp.user_id and a.revoked_at is null
    join public.staff_role_permissions rp on rp.role_id = a.role_id
    join public.staff_permissions p on p.id = rp.permission_id
    where sp.user_id = target_user and sp.status = 'active' and p.key = permission_key
  )
$$;
revoke all on function private.loopboard_staff_has_permission(uuid, text) from public, anon, authenticated;

create or replace function private.loopboard_user_sees_board(target_student uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.has_active_premium(target_student), false)
     and (private.loopboard_staff_has_permission(target_user, 'student_workspace.read')
          or private.loopboard_staff_has_permission(target_user, 'student_workspace.read_all'))
     and (
       private.loopboard_staff_has_permission(target_user, 'student_workspace.read_all')
       or exists (select 1 from public.mentor_assignments m
                  where m.student_id = target_student and m.mentor_id = target_user and m.status = 'active')
       or exists (select 1 from public.loopboard_access_grants g
                  where g.student_id = target_student and g.grantee_id = target_user
                    and g.status = 'active' and g.expires_at > now())
     )
$$;
revoke all on function private.loopboard_user_sees_board(uuid, uuid) from public, anon, authenticated;

-- 4. Who may I mention here? Names only. ---------------------------------------------------------------
--   student → their assigned mentor + active fellows (all can see the board)
--   staff (manager or fellow) → active staff with student_workspace.read or read_all, with can_see
--   parents and everyone else → refused
create or replace function public.loopboard_mentionable(target_student uuid)
returns table (user_id uuid, person text, can_see boolean)
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not private.loopboard_can_read(target_student) then raise exception 'loopboard_not_found'; end if;
  if actor = target_student then
    return query
      select sp.user_id, coalesce(nullif(trim(sp.display_name), ''), 'Your mentor'), true
      from public.staff_profiles sp
      where sp.status = 'active' and (
        exists (select 1 from public.mentor_assignments m where m.student_id = target_student and m.mentor_id = sp.user_id and m.status = 'active')
        or exists (select 1 from public.loopboard_access_grants g where g.student_id = target_student and g.grantee_id = sp.user_id
                   and g.status = 'active' and g.expires_at > now()))
      order by 2;
  -- admins hold read_all without the plain read key
  elsif private.has_staff_permission('student_workspace.read') or private.has_staff_permission('student_workspace.read_all') then
    return query
      select sp.user_id, coalesce(nullif(trim(sp.display_name), ''), 'Staff'), private.loopboard_user_sees_board(target_student, sp.user_id)
      from public.staff_profiles sp
      where sp.status = 'active' and sp.user_id <> actor
        and (private.loopboard_staff_has_permission(sp.user_id, 'student_workspace.read')
             or private.loopboard_staff_has_permission(sp.user_id, 'student_workspace.read_all'))
      order by 2;
  else
    raise exception 'loopboard_not_found';
  end if;
end;
$$;
revoke all on function public.loopboard_mentionable(uuid) from public, anon;
grant execute on function public.loopboard_mentionable(uuid) to authenticated;

-- 5. Tell one mentioned person (they can see the board now). -------------------------------------------
create or replace function private.loopboard_notify_mention(target_mention public.loopboard_comment_mentions)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.workspace_comments%rowtype;
  card_title text;
  student_label text;
  author_label text;
begin
  select * into c from public.workspace_comments where id = target_mention.comment_id;
  if c.id is null then return; end if;
  select t.title into card_title from public.student_tasks t where t.id = c.task_id;
  select coalesce(nullif(trim(p.full_name), ''), p.pgs_code, 'a student') into student_label from public.profiles p where p.id = c.student_id;
  select coalesce(
           (select nullif(trim(sp.display_name), '') from public.staff_profiles sp where sp.user_id = c.author_id),
           case when c.author_id = c.student_id then student_label end,
           'Someone') into author_label;
  perform private.enqueue_staff_notification(
    target_mention.mentioned_user_id,
    'loopboard.mentioned',
    'Mentioned on Loopboard',
    left(author_label || ' mentioned you on ' || student_label || '''s card "' || coalesce(card_title, 'a card') || '": ' || c.body, 2000),
    c.student_id, 'workspace_comment', c.id::text,
    '/workspace/loopboard?student=' || c.student_id::text,
    'loopboard-mention:' || c.id::text || ':' || target_mention.mentioned_user_id::text);
  update public.loopboard_comment_mentions set state = 'notified', notified_at = now() where id = target_mention.id;
end;
$$;
revoke all on function private.loopboard_notify_mention(public.loopboard_comment_mentions) from public, anon, authenticated;

-- After an approval: waiting mentions of that person on that board are sent now.
create or replace function private.loopboard_release_mentions(grant_row public.loopboard_access_grants)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.loopboard_comment_mentions%rowtype;
begin
  if grant_row.status <> 'active' then return; end if;
  for m in select * from public.loopboard_comment_mentions
           where student_id = grant_row.student_id and mentioned_user_id = grant_row.grantee_id and state = 'waiting_access'
  loop
    perform private.loopboard_notify_mention(m);
  end loop;
end;
$$;
revoke all on function private.loopboard_release_mentions(public.loopboard_access_grants) from public, anon, authenticated;

-- 6. Record the mentions of a comment the caller has just written (their own, under a minute old, once). --
-- In public (callers have no access to schema private); every check is inside.
create or replace function public.loopboard_record_mentions(target_comment uuid, mention_ids uuid[])
returns table (user_id uuid, person text)
language plpgsql security definer set search_path = '' as $$
declare
  c public.workspace_comments%rowtype;
  pick record;
  row_out public.loopboard_comment_mentions%rowtype;
begin
  select * into c from public.workspace_comments where id = target_comment;
  if c.id is null or c.task_id is null or c.author_id <> auth.uid() or c.created_at < now() - interval '1 minute' then
    raise exception 'loopboard_not_found';
  end if;
  -- Callable only once per comment, so nobody re-sends notifications by calling it again.
  if exists (select 1 from public.loopboard_comment_mentions x where x.comment_id = c.id) then raise exception 'loopboard_not_found'; end if;
  if coalesce(cardinality(mention_ids), 0) = 0 then return; end if;
  if cardinality(mention_ids) > 10 then raise exception 'loopboard_too_many_mentions'; end if;
  for pick in
    select distinct on (m.user_id) m.user_id, m.person, m.can_see
    from public.loopboard_mentionable(c.student_id) m
    where m.user_id = any(mention_ids)
  loop
    insert into public.loopboard_comment_mentions(comment_id, student_id, mentioned_user_id, person, state)
    values (c.id, c.student_id, pick.user_id, left(pick.person, 120), case when pick.can_see then 'notified' else 'waiting_access' end)
    on conflict (comment_id, mentioned_user_id) do nothing
    returning * into row_out;
    if row_out.id is null then continue; end if;
    if pick.can_see then
      perform private.loopboard_notify_mention(row_out);
    else
      user_id := pick.user_id; person := pick.person; return next;
    end if;
    row_out := null;
  end loop;
end;
$$;
revoke all on function public.loopboard_record_mentions(uuid, uuid[]) from public, anon;
grant execute on function public.loopboard_record_mentions(uuid, uuid[]) to authenticated;

-- 7. Post a card comment with mentions, in one transaction. ---------------------------------------------
-- SECURITY INVOKER: the comment insert runs under the caller's own RLS and the R5 / B4 triggers,
-- exactly like a direct insert; only the mention bookkeeping above runs with definer rights.
create or replace function public.loopboard_post_comment(
  target_task uuid, comment_body text, comment_visibility text default 'student_visible', mention_ids uuid[] default '{}'
) returns table (user_id uuid, person text)
language plpgsql security invoker set search_path = '' as $$
declare
  sid uuid;
  cid uuid;
begin
  select t.student_id into sid from public.student_tasks t where t.id = target_task;
  if sid is null then raise exception 'loopboard_not_found'; end if;
  insert into public.workspace_comments(student_id, author_id, body, visibility, task_id)
  values (sid, auth.uid(), comment_body, case when comment_visibility = 'staff_only' then 'staff_only' else 'student_visible' end, target_task)
  returning id into cid;
  return query select * from public.loopboard_record_mentions(cid, mention_ids);
end;
$$;
revoke all on function public.loopboard_post_comment(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.loopboard_post_comment(uuid, text, text, uuid[]) to authenticated;

-- 8. Approvals release waiting mentions (same bodies as R2a + one line) -------------------------------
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
    perform private.loopboard_release_mentions(row_out);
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
  perform private.loopboard_release_mentions(g);
end;
$$;

revoke all on function public.loopboard_request_access(uuid, uuid, text, integer, text) from public, anon;
grant execute on function public.loopboard_request_access(uuid, uuid, text, integer, text) to authenticated;
revoke all on function public.loopboard_decide_access(uuid, boolean, text, integer) from public, anon;
grant execute on function public.loopboard_decide_access(uuid, boolean, text, integer) to authenticated;
