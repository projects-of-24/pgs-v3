-- B7 Loopboard: "finish X first" (owner mockup "Loopboard Lab", 2026-12).
--   * A card can wait on one other card of the same student ("Must finish first").
--   * While that card is not in Completed, the STUDENT cannot move the waiting card to another
--     column (reordering inside its column is fine). Staff can still move it.
--   * Mentors (and fellows with edit access) set or clear it. It must point to a live card of the
--     same student, never the card itself, and never make a loop (A waits on B waits on A).
--   * The guard trigger checks every way the column can be set, not only the function below.
--   * As in the mockup, only moving is locked: uploading a document still works as before.

alter table public.student_tasks
  add column if not exists prerequisite_task_id uuid references public.student_tasks(id) on delete set null;
create index if not exists student_tasks_prerequisite_idx on public.student_tasks (prerequisite_task_id) where prerequisite_task_id is not null;

create or replace function private.loopboard_prerequisite_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pre public.student_tasks%rowtype;
  walker uuid;
  steps integer := 0;
begin
  if new.prerequisite_task_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.prerequisite_task_id is not distinct from old.prerequisite_task_id then return new; end if;
  if new.prerequisite_task_id = new.id then raise exception 'loopboard_prerequisite_invalid'; end if;
  select * into pre from public.student_tasks where id = new.prerequisite_task_id;
  if pre.id is null or pre.student_id <> new.student_id or pre.status <> 'live' then
    raise exception 'loopboard_prerequisite_invalid';
  end if;
  -- Walk the chain from the new prerequisite; reaching this card again would be a loop.
  walker := pre.prerequisite_task_id;
  while walker is not null loop
    if walker = new.id then raise exception 'loopboard_prerequisite_loop'; end if;
    steps := steps + 1;
    if steps > 200 then raise exception 'loopboard_prerequisite_loop'; end if;
    select prerequisite_task_id into walker from public.student_tasks where id = walker;
  end loop;
  return new;
end;
$$;
revoke all on function private.loopboard_prerequisite_guard() from public, anon, authenticated;
drop trigger if exists loopboard_prerequisite_guard on public.student_tasks;
create trigger loopboard_prerequisite_guard
  before insert or update of prerequisite_task_id on public.student_tasks
  for each row execute function private.loopboard_prerequisite_guard();

-- Is this card still waiting on an unfinished card?
create or replace function private.loopboard_waiting_on(target_task uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select pre.id
    from public.student_tasks t
    join public.student_tasks pre on pre.id = t.prerequisite_task_id
    join public.student_board_columns c on c.id = pre.column_id
   where t.id = target_task and c.key <> 'completed'
$$;
revoke all on function private.loopboard_waiting_on(uuid) from public, anon, authenticated;

-- Set or clear "Must finish first". Staff who manage the student, or fellows with edit access.
create or replace function public.loopboard_set_prerequisite(target_task uuid, prerequisite uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  task_row public.student_tasks%rowtype;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or auth.uid() is null or not coalesce(private.loopboard_can_write(task_row.student_id), false) then
    raise exception 'loopboard_not_found';
  end if;
  if task_row.prerequisite_task_id is not distinct from prerequisite then return; end if;
  update public.student_tasks
     set prerequisite_task_id = prerequisite, updated_by = auth.uid(), updated_at = now()
   where id = target_task;
  perform private.write_audit_event('loopboard.card.prerequisite', auth.uid(), 'student_task', target_task::text, 'succeeded',
    'loopboard', jsonb_build_object('student_id', task_row.student_id, 'prerequisite_task_id', prerequisite), null);
end;
$$;
revoke all on function public.loopboard_set_prerequisite(uuid, uuid) from public, anon;
grant execute on function public.loopboard_set_prerequisite(uuid, uuid) to authenticated;

-- Moves: same as 20261229170000, plus the student-only lock when the column changes.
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
    if dest_col.id <> task_row.column_id and private.loopboard_waiting_on(task_row.id) is not null then
      raise exception 'loopboard_prerequisite_open';
    end if;
  end if;
  perform private.loopboard_place_task(task_row.id, dest_col.id, target_index, actor);
end;
$$;
revoke all on function public.loopboard_move_task(uuid, uuid, integer) from public, anon;
grant execute on function public.loopboard_move_task(uuid, uuid, integer) to authenticated;
