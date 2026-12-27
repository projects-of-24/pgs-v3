-- LB-4b Loopboard: card moves in the card thread.
-- One truth: every column change is written to public.audit_events (append-only).
-- Students cannot read audit_events (staff `audit.read` only), so a narrow
-- security-definer reader returns only that student's card moves, without actor ids.

create or replace function private.loopboard_log_move()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  from_key text;
  to_key text;
  move_reason text;
begin
  select key into from_key from public.student_board_columns where id = old.column_id;
  select key into to_key from public.student_board_columns where id = new.column_id;
  -- depth 1 = a person moved the card (drag / API); depth > 1 = the document flow moved it.
  move_reason := case
    when pg_trigger_depth() > 1 and to_key = 'draft_phase' then 'submitted'
    when pg_trigger_depth() > 1 and to_key = 'completed' then 'approved'
    else 'moved'
  end;
  perform private.write_audit_event(
    'loopboard.task.moved',
    auth.uid(),
    'student_task',
    new.id::text,
    'succeeded',
    'loopboard',
    jsonb_build_object('student_id', new.student_id, 'from', from_key, 'to', to_key, 'reason', move_reason),
    null
  );
  return new;
end;
$$;
revoke all on function private.loopboard_log_move() from public, anon, authenticated;

drop trigger if exists loopboard_log_move on public.student_tasks;
create trigger loopboard_log_move
  after update of column_id on public.student_tasks
  for each row
  when (old.column_id is distinct from new.column_id)
  execute function private.loopboard_log_move();

create or replace function public.loopboard_task_moves(target_student uuid)
returns table (
  event_id uuid,
  task_id uuid,
  from_key text,
  to_key text,
  reason text,
  mover text,
  moved_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.can_access_premium_student(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  return query
    select
      a.id,
      t.id,
      a.metadata->>'from',
      a.metadata->>'to',
      a.metadata->>'reason',
      case
        when a.metadata->>'reason' in ('submitted', 'approved') then 'system'
        when a.actor_user_id = target_student then 'student'
        else 'mentor'
      end,
      a.occurred_at
    from public.student_tasks t
    join public.audit_events a
      on a.target_type = 'student_task'
     and a.target_id = t.id::text
     and a.event_type = 'loopboard.task.moved'
    where t.student_id = target_student
      and a.metadata->>'student_id' = target_student::text
    order by a.occurred_at;
end;
$$;
revoke all on function public.loopboard_task_moves(uuid) from public, anon;
grant execute on function public.loopboard_task_moves(uuid) to authenticated;
