-- B3 + B4 Loopboard: student suggestions and mentor drafts.
--   student_tasks.status: 'live' (normal card) · 'draft' (mentor preparing; only staff see it)
--                         · 'suggested' (student proposed; waits for the mentor to accept or decline)
-- Rules:
--   * Drafts are invisible to the student (RLS) and to parents (guardian reader shows live only).
--   * Checklist items and move history of a draft are hidden the same way; comments on a draft
--     are forced staff-only.
--   * Only draft -> live and suggested -> live are allowed. No card goes back to draft.
--   * A draft or suggested card cannot ask for a document (the slot would appear in
--     Upload Your Docs); the mentor asks after publishing / accepting.
--   * A student cannot move, upload to, or tick a suggested card; at most 5 waiting suggestions.
--   * No "board updated" student notification while a card is draft or suggested.

alter table public.student_tasks
  add column if not exists status text not null default 'live';
alter table public.student_tasks drop constraint if exists student_tasks_status_check;
alter table public.student_tasks
  add constraint student_tasks_status_check check (status in ('live', 'draft', 'suggested'));

-- Who may see drafts of this student's board: the active mentor or privileged staff.
create or replace function private.loopboard_sees_drafts(target_student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_active_mentor(target_student) or private.is_privileged_staff();
$$;
revoke all on function private.loopboard_sees_drafts(uuid) from public, anon;
grant execute on function private.loopboard_sees_drafts(uuid) to authenticated;

-- 1. Read policies -------------------------------------------------------------------------
drop policy if exists "authorized users read shared student tasks" on public.student_tasks;
create policy "authorized users read shared student tasks" on public.student_tasks
  for select to authenticated
  using (private.can_access_premium_student(student_id)
         and (status <> 'draft' or private.loopboard_sees_drafts(student_id)));

drop policy if exists "read checklist of accessible board" on public.student_task_checklist_items;
create policy "read checklist of accessible board" on public.student_task_checklist_items
  for select to authenticated
  using (private.can_access_premium_student(student_id)
         and (private.loopboard_sees_drafts(student_id)
              or exists (select 1 from public.student_tasks t where t.id = task_id and t.status <> 'draft')));

-- 2. Status guard ---------------------------------------------------------------------------
create or replace function private.loopboard_status_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'suggested' and auth.uid() is distinct from new.student_id then
      raise exception 'loopboard_not_found';
    end if;
    if new.status <> 'live' and new.document_requirement_id is not null then
      raise exception 'loopboard_card_not_live';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status
     and not (old.status in ('draft', 'suggested') and new.status = 'live') then
    raise exception 'loopboard_status_change';
  end if;
  if new.status <> 'live' and new.document_requirement_id is not null then
    raise exception 'loopboard_card_not_live';
  end if;
  return new;
end;
$$;
revoke all on function private.loopboard_status_guard() from public, anon, authenticated;
drop trigger if exists loopboard_status_guard on public.student_tasks;
create trigger loopboard_status_guard
  before insert or update of status, document_requirement_id on public.student_tasks
  for each row execute function private.loopboard_status_guard();

-- Comments on a draft card are staff-only, whoever writes them.
create or replace function private.loopboard_draft_comment_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.task_id is not null
     and exists (select 1 from public.student_tasks t where t.id = new.task_id and t.status = 'draft') then
    if not private.loopboard_sees_drafts(new.student_id) then raise exception 'loopboard_not_found'; end if;
    new.visibility := 'staff_only';
  end if;
  return new;
end;
$$;
revoke all on function private.loopboard_draft_comment_guard() from public, anon, authenticated;
drop trigger if exists loopboard_draft_comment_guard on public.workspace_comments;
create trigger loopboard_draft_comment_guard
  before insert on public.workspace_comments
  for each row execute function private.loopboard_draft_comment_guard();

-- 3. Student notification skip while draft / suggested -------------------------------------
-- Same body as 20261227140000 (LB-5), plus the status skip.
create or replace function private.notify_premium_workspace_change()
returns trigger language plpgsql security definer set search_path='' as $$
declare payload jsonb;target_student uuid;event_name text;event_title text;destination text;
begin
  if tg_op='DELETE' then return old;end if;
  if tg_table_name='student_tasks' and (to_jsonb(new)->>'status') in ('draft','suggested') then
    return new;
  end if;
  if tg_table_name='student_tasks' and tg_op='UPDATE'
    and (to_jsonb(old) - array['sort_order','updated_at','updated_by'])
      = (to_jsonb(new) - array['sort_order','updated_at','updated_by']) then
    return new;
  end if;
  payload:=to_jsonb(new);target_student:=(payload->>'student_id')::uuid;
  if tg_table_name='student_alerts' and tg_op='INSERT' then
    event_name:='important_alert';event_title:='You have a new important alert';destination:='/feed_track_progress';
  elsif tg_table_name='student_tasks' then
    event_name:='task_change';event_title:='Your progress board was updated';destination:='/feed_track_progress';
  elsif tg_table_name='review_queue_items' then
    if coalesce((payload->>'student_visible')::boolean,true) is not true then return new;end if;
    event_name:='review_change';event_title:='Your review queue was updated';destination:='/feed_track_progress';
  elsif tg_table_name='student_university_selections' then
    event_name:='university_change';event_title:='Your university list was updated';destination:='/dashboard#where-you-stand';
  else return new;end if;
  insert into public.notifications(student_id,event_type,title,section,reference_type,reference_id,destination_path)
  values(target_student,event_name,event_title,'premium',tg_table_name,payload->>'id',destination);
  return new;
end;$$;
revoke all on function private.notify_premium_workspace_change() from public,anon,authenticated;

-- 4. Student suggests / withdraws ---------------------------------------------------------
create or replace function public.loopboard_suggest_card(card_title text, card_details text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  start_col uuid;
  next_sort integer;
  new_id uuid;
  clean_title text := trim(coalesce(card_title, ''));
  clean_details text := trim(coalesce(card_details, ''));
  student_label text;
  mentor record;
begin
  if actor is null or not private.has_active_premium(actor) then raise exception 'loopboard_not_found'; end if;
  if char_length(clean_title) not between 1 and 255 or char_length(clean_details) > 2000 then
    raise exception 'loopboard_bad_suggestion';
  end if;
  select id into start_col from public.student_board_columns where student_id = actor and key = 'journey_map';
  if start_col is null then raise exception 'loopboard_not_found'; end if;
  perform 1 from public.profiles where id = actor for update; -- one suggestion at a time per student
  if (select count(*) from public.student_tasks where student_id = actor and status = 'suggested') >= 5 then
    raise exception 'loopboard_suggestions_full';
  end if;
  select coalesce(max(sort_order), 0) + 1000 into next_sort from public.student_tasks where column_id = start_col;
  insert into public.student_tasks(student_id, column_id, title, details, sort_order, status, created_by, updated_by)
  values (actor, start_col, clean_title, clean_details, next_sort, 'suggested', actor, actor)
  returning id into new_id;

  select coalesce(nullif(trim(p.full_name), ''), p.pgs_code, 'Student') into student_label from public.profiles p where p.id = actor;
  for mentor in select a.mentor_id from public.mentor_assignments a where a.student_id = actor and a.status = 'active' loop
    perform private.enqueue_staff_notification(
      mentor.mentor_id, 'loopboard.card_suggested', 'Student suggested a Loopboard card',
      left(coalesce(student_label, 'Student') || ' suggested "' || clean_title || '".', 2000),
      actor, 'student_task', new_id::text, '/ops/students/' || actor::text, 'loopboard-suggest:' || new_id::text);
  end loop;
  return new_id;
end;
$$;
revoke all on function public.loopboard_suggest_card(text, text) from public, anon;
grant execute on function public.loopboard_suggest_card(text, text) to authenticated;

create or replace function public.loopboard_withdraw_suggestion(target_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  delete from public.student_tasks
   where id = target_task and student_id = actor and status = 'suggested' and created_by = actor;
  if not found then raise exception 'loopboard_not_found'; end if;
end;
$$;
revoke all on function public.loopboard_withdraw_suggestion(uuid) from public, anon;
grant execute on function public.loopboard_withdraw_suggestion(uuid) to authenticated;

-- 5. Mentor accepts / declines a suggestion, publishes a draft -------------------------------
create or replace function public.loopboard_set_card_live(target_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare task_row public.student_tasks%rowtype;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or not private.can_manage_premium_student(task_row.student_id) then
    raise exception 'loopboard_not_found';
  end if;
  if task_row.status = 'live' then return; end if;
  update public.student_tasks set status = 'live', updated_by = auth.uid(), updated_at = now() where id = task_row.id;
end;
$$;
revoke all on function public.loopboard_set_card_live(uuid) from public, anon;
grant execute on function public.loopboard_set_card_live(uuid) to authenticated;

create or replace function public.loopboard_decline_suggestion(target_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare task_row public.student_tasks%rowtype;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or task_row.status <> 'suggested'
     or not private.can_manage_premium_student(task_row.student_id) then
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

-- 6. Existing student paths refuse non-live cards -------------------------------------------
-- Same as 20261227120000 (LB-3), plus: a student moves live cards only.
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
  staff_actor := private.can_manage_premium_student(task_row.student_id);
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

-- Same as 20261229130000 (B1), plus: a student ticks items on live cards only.
create or replace function public.loopboard_toggle_check(target_item uuid, mark_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  item public.student_task_checklist_items%rowtype;
begin
  if actor is null or mark_done is null then raise exception 'loopboard_not_found'; end if;
  select * into item from public.student_task_checklist_items where id = target_item for update;
  if item.id is null then raise exception 'loopboard_not_found'; end if;
  if not private.can_manage_premium_student(item.student_id)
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

-- Same as 20261227130000 (LB-4b), plus: moves of a draft card are hidden from the student.
create or replace function public.loopboard_task_moves(target_student uuid)
returns table (event_id uuid, task_id uuid, from_key text, to_key text, reason text, mover text, moved_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare sees boolean;
begin
  if auth.uid() is null or not private.can_access_premium_student(target_student) then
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

-- 7. Smart refresh fingerprint: drafts count only for staff; status is part of the stamp ----
create or replace function public.loopboard_board_version(target_student uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare stamp text;
declare sees_staff boolean;
begin
  if auth.uid() is null or not private.can_access_premium_student(target_student) then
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

-- 8. Parents see live cards only (same as 20261229140000, plus status = 'live') -------------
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
      where t.student_id = p_student_id and t.column_id = bc.id and t.status = 'live'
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
