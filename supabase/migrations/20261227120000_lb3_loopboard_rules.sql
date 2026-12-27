-- LB-3 Loopboard rules (owner decisions 2026-12-26, see docs/LOOPBOARD-KANBAN.md)
--
-- One board truth stays student_board_columns -> student_tasks. This adds:
--   1. per-column "student can drop here" rule (Jira-style, tiny student version)
--   2. a card can own ONE document slot (requirement_kind 'task'), created only
--      when the mentor marks the card "needs a document"
--   3. card thread = workspace_comments.task_id (no second comments system)
--   4. one move RPC that enforces the column rules server-side
--   5. document flow: upload -> Draft Phase, approve -> Completed,
--      reject -> card stays + mentor note posted to the card thread
--
-- Students still cannot insert/update/delete student_tasks directly (RLS
-- unchanged); every student move goes through public.loopboard_move_task.

-- ---------------------------------------------------------------------------
-- 1. Column rule
-- ---------------------------------------------------------------------------
alter table public.student_board_columns
  add column if not exists student_can_drop boolean not null default false;

update public.student_board_columns
set student_can_drop = true, updated_at = now()
where key in ('journey_map', 'in_progress', 'draft_phase');

create or replace function private.ensure_default_board_columns(
  target_student uuid,
  actor uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.student_board_columns(
    student_id, key, title, sort_order, created_by, student_can_drop
  )
  values
    (target_student, 'journey_map', 'Journey Map', 10, actor, true),
    (target_student, 'in_progress', 'In Progress', 20, actor, true),
    (target_student, 'draft_phase', 'Draft Phase', 30, actor, true),
    (target_student, 'completed', 'Completed', 40, actor, false)
  on conflict (student_id, key) do update
  set title = excluded.title,
      sort_order = excluded.sort_order,
      updated_at = now();
  -- student_can_drop is deliberately NOT overwritten: it is the mentor's setting.
end;
$$;
revoke all on function private.ensure_default_board_columns(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Task document slot
-- ---------------------------------------------------------------------------
alter table public.student_document_requirements
  drop constraint if exists student_document_requirements_requirement_kind_check;
alter table public.student_document_requirements
  add constraint student_document_requirements_requirement_kind_check
  check (requirement_kind in ('required', 'additional', 'requested', 'task'));

-- Same document name may repeat for task slots ("SOP" for two universities);
-- every other kind keeps one slot per name per student.
alter table public.student_document_requirements
  drop constraint if exists student_document_requirements_student_id_document_type_key;
create unique index if not exists student_document_requirements_student_type_uidx
  on public.student_document_requirements(student_id, document_type)
  where requirement_kind <> 'task';

alter table public.student_tasks
  add column if not exists document_requirement_id uuid,
  add column if not exists accent text not null default 'none';

alter table public.student_tasks
  drop constraint if exists student_tasks_accent_check;
alter table public.student_tasks
  add constraint student_tasks_accent_check
  check (accent in ('none', 'pink', 'purple', 'mint', 'green'));

alter table public.student_tasks
  drop constraint if exists student_tasks_requirement_unique;
alter table public.student_tasks
  add constraint student_tasks_requirement_unique unique (document_requirement_id);

alter table public.student_tasks
  drop constraint if exists student_tasks_requirement_fk;
alter table public.student_tasks
  add constraint student_tasks_requirement_fk
  foreign key (document_requirement_id, student_id)
  references public.student_document_requirements(id, student_id)
  on delete set null (document_requirement_id);

alter table public.workspace_comments
  drop constraint if exists workspace_comments_task_fk; -- re-run safe: depends on the key below
alter table public.student_tasks
  drop constraint if exists student_tasks_id_student_unique;
alter table public.student_tasks
  add constraint student_tasks_id_student_unique unique (id, student_id);

-- ---------------------------------------------------------------------------
-- 3. Card thread
-- ---------------------------------------------------------------------------
alter table public.workspace_comments
  add column if not exists task_id uuid;

alter table public.workspace_comments
  drop constraint if exists workspace_comments_task_fk;
alter table public.workspace_comments
  add constraint workspace_comments_task_fk
  foreign key (task_id, student_id)
  references public.student_tasks(id, student_id)
  on delete set null (task_id);

create index if not exists workspace_comments_task_idx
  on public.workspace_comments(task_id, created_at)
  where task_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Placement + move
-- ---------------------------------------------------------------------------
-- Puts a task at a 0-based index in a column (null = end) and renumbers that
-- column in steps of 1000. Only rows whose order really changes are written;
-- each written row is stamped with the actor (protect_workspace_actor_columns).
-- The task column is document_requirement_id, not requirement_id: that name is
-- frozen by protect_workspace_actor_columns for documents.
create or replace function private.loopboard_place_task(
  target_task uuid,
  target_column uuid,
  target_index integer,
  actor uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ordered uuid[];
  pos integer;
  total integer;
begin
  select coalesce(array_agg(t.id order by t.sort_order, t.created_at, t.id), '{}'::uuid[])
  into ordered
  from public.student_tasks t
  where t.column_id = target_column
    and t.id <> target_task;

  total := cardinality(ordered);
  pos := greatest(0, least(coalesce(target_index, total), total));
  ordered := ordered[1:pos] || target_task || ordered[pos + 1:total];

  update public.student_tasks t
  set column_id = case when t.id = target_task then target_column else t.column_id end,
      sort_order = (x.ord::integer) * 1000,
      updated_by = coalesce(actor, t.updated_by),
      updated_at = now()
  from unnest(ordered) with ordinality as x(id, ord)
  where t.id = x.id
    and (t.id = target_task or t.sort_order is distinct from (x.ord::integer) * 1000);
end;
$$;
revoke all on function private.loopboard_place_task(uuid, uuid, integer, uuid) from public, anon, authenticated;

-- Missing and forbidden give the same error (no IDOR oracle).
create or replace function public.loopboard_move_task(
  target_task uuid,
  target_column uuid,
  target_index integer default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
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

  select * into dest_col
  from public.student_board_columns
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

-- ---------------------------------------------------------------------------
-- 5. Mentor marks / unmarks "needs a document"
-- ---------------------------------------------------------------------------
create or replace function public.loopboard_set_task_document(
  target_task uuid,
  wants_document boolean
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_row public.student_tasks%rowtype;
  slot uuid;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or not private.can_manage_premium_student(task_row.student_id) then
    raise exception 'loopboard_not_found';
  end if;

  if wants_document then
    if task_row.document_requirement_id is not null then return task_row.document_requirement_id; end if;
    insert into public.student_document_requirements(
      student_id, document_type, requirement_kind, instructions, requested_by
    ) values (
      task_row.student_id, left(task_row.title, 160), 'task', '', auth.uid()
    ) returning id into slot;
    update public.student_tasks
    set document_requirement_id = slot, updated_by = auth.uid(), updated_at = now()
    where id = task_row.id;
    return slot;
  end if;

  if task_row.document_requirement_id is null then return null; end if;
  if exists (select 1 from public.student_documents d where d.requirement_id = task_row.document_requirement_id) then
    raise exception 'loopboard_document_exists';
  end if;
  update public.student_tasks
  set document_requirement_id = null, updated_by = auth.uid(), updated_at = now()
  where id = task_row.id;
  delete from public.student_document_requirements where id = task_row.document_requirement_id;
  return null;
end;
$$;
revoke all on function public.loopboard_set_task_document(uuid, boolean) from public, anon;
grant execute on function public.loopboard_set_task_document(uuid, boolean) to authenticated;

-- Card title rename keeps its slot name in step (Upload Your Docs shows it).
-- Card deleted: an empty slot goes with it; a slot holding documents stays
-- (documents are records, students never lose them).
create or replace function private.loopboard_task_slot_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.document_requirement_id is not null and new.title is distinct from old.title then
      update public.student_document_requirements
      set document_type = left(new.title, 160), updated_at = now()
      where id = new.document_requirement_id;
    end if;
    return new;
  end if;
  if old.document_requirement_id is not null
    and not exists (select 1 from public.student_documents d where d.requirement_id = old.document_requirement_id) then
    delete from public.student_document_requirements where id = old.document_requirement_id;
  end if;
  return old;
end;
$$;
revoke all on function private.loopboard_task_slot_sync() from public, anon, authenticated;

drop trigger if exists loopboard_task_slot_sync on public.student_tasks;
create trigger loopboard_task_slot_sync
  after update of title or delete on public.student_tasks
  for each row execute function private.loopboard_task_slot_sync();

-- ---------------------------------------------------------------------------
-- 6. Document flow
-- ---------------------------------------------------------------------------
-- No new upload while the card's latest document waits for the mentor or is
-- approved. Rejected (or no document yet) reopens upload.
create or replace function private.loopboard_upload_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  latest text;
begin
  if not exists (select 1 from public.student_tasks t where t.document_requirement_id = new.requirement_id) then
    return new;
  end if;
  select d.qc_status into latest
  from public.student_documents d
  where d.requirement_id = new.requirement_id
    and d.superseded_at is null
    and d.archived_at is null
    and d.purged_at is null
  order by d.version desc
  limit 1;
  if latest in ('pending', 'in_review', 'approved') then
    raise exception 'loopboard_waiting_for_review';
  end if;
  return new;
end;
$$;
revoke all on function private.loopboard_upload_guard() from public, anon, authenticated;

drop trigger if exists loopboard_upload_guard on public.document_upload_sessions;
create trigger loopboard_upload_guard
  before insert on public.document_upload_sessions
  for each row execute function private.loopboard_upload_guard();

create or replace function private.loopboard_document_flow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_row public.student_tasks%rowtype;
  target_key text;
  dest uuid;
  note_author uuid;
begin
  select * into task_row from public.student_tasks where document_requirement_id = new.requirement_id;
  if task_row.id is null then return new; end if;

  if tg_op = 'INSERT' then
    target_key := 'draft_phase';
  elsif new.superseded_at is not null or new.archived_at is not null then
    return new;
  elsif new.qc_status = 'approved' then
    target_key := 'completed';
  elsif new.qc_status = 'rejected' then
    if coalesce(btrim(new.review_note), '') = '' then
      raise exception 'loopboard_reject_needs_note';
    end if;
    note_author := coalesce(new.reviewed_by, auth.uid());
    if note_author is not null then
      insert into public.workspace_comments(student_id, author_id, body, visibility, task_id)
      values (task_row.student_id, note_author, left(btrim(new.review_note), 4000), 'student_visible', task_row.id);
    end if;
    return new; -- owner decision (a): card stays in Draft Phase
  else
    return new;
  end if;

  select c.id into dest
  from public.student_board_columns c
  where c.student_id = task_row.student_id and c.key = target_key;
  if dest is null or dest = task_row.column_id then return new; end if;

  perform private.loopboard_place_task(task_row.id, dest, null, auth.uid());
  return new;
end;
$$;
revoke all on function private.loopboard_document_flow() from public, anon, authenticated;

drop trigger if exists loopboard_document_flow on public.student_documents;
create trigger loopboard_document_flow
  after insert or update of qc_status on public.student_documents
  for each row execute function private.loopboard_document_flow();
