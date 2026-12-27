-- LB-5 Loopboard: notifications + smart refresh.
-- 1. Student "board updated" notification fired once per row, so one drag that renumbers
--    the column sent several. Re-ordering-only updates (sort_order / updated_*) no longer notify.
-- 2. A student moving a card notifies the assigned mentor (Ops notifications, one per move).
--    Thread comments and clean uploads already notify mentors (OPS-08 triggers).
-- 3. public.loopboard_board_version(student): one small query the board polls to know
--    whether anything changed, so it reloads only then.

-- 1 ---------------------------------------------------------------------------------------
-- Same body as 20260817185841, plus the re-order skip for student_tasks updates.
create or replace function private.notify_premium_workspace_change()
returns trigger language plpgsql security definer set search_path='' as $$
declare payload jsonb;target_student uuid;event_name text;event_title text;destination text;
begin
  if tg_op='DELETE' then return old;end if;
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

-- 2 ---------------------------------------------------------------------------------------
-- Same as 20261227130000 (LB-4b), plus the mentor notification for student drags.
create or replace function private.loopboard_log_move()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  from_key text;
  to_key text;
  from_title text;
  to_title text;
  move_reason text;
  event_id uuid;
  mentor record;
  student_label text;
begin
  select key, title into from_key, from_title from public.student_board_columns where id = old.column_id;
  select key, title into to_key, to_title from public.student_board_columns where id = new.column_id;
  -- depth 1 = a person moved the card (drag / API); depth > 1 = the document flow moved it.
  move_reason := case
    when pg_trigger_depth() > 1 and to_key = 'draft_phase' then 'submitted'
    when pg_trigger_depth() > 1 and to_key = 'completed' then 'approved'
    else 'moved'
  end;
  event_id := private.write_audit_event(
    'loopboard.task.moved',
    auth.uid(),
    'student_task',
    new.id::text,
    'succeeded',
    'loopboard',
    jsonb_build_object('student_id', new.student_id, 'from', from_key, 'to', to_key, 'reason', move_reason),
    null
  );

  if move_reason = 'moved' and auth.uid() = new.student_id then
    select coalesce(nullif(trim(p.full_name), ''), p.pgs_code, 'Student') into student_label
    from public.profiles p where p.id = new.student_id;
    for mentor in
      select a.mentor_id from public.mentor_assignments a
      where a.student_id = new.student_id and a.status = 'active'
    loop
      perform private.enqueue_staff_notification(
        mentor.mentor_id,
        'loopboard.card_moved',
        'Student moved a Loopboard card',
        left(coalesce(student_label, 'Student') || ' moved "' || new.title || '" from ' || coalesce(from_title, from_key) || ' to ' || coalesce(to_title, to_key) || '.', 2000),
        new.student_id,
        'student_task',
        new.id::text,
        '/ops/students/' || new.student_id::text,
        'loopboard-move:' || event_id::text
      );
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.loopboard_log_move() from public, anon, authenticated;

-- 3 ---------------------------------------------------------------------------------------
create or replace function public.loopboard_board_version(target_student uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare stamp text;
begin
  if auth.uid() is null or not private.can_access_premium_student(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  select md5(concat_ws('|',
    (select coalesce(string_agg(id::text || ':' || column_id::text || ':' || sort_order::text || ':' || updated_at::text || ':' || md5(title || coalesce(details, '') || accent), ',' order by id), '')
       from public.student_tasks where student_id = target_student),
    (select coalesce(string_agg(id::text || ':' || student_can_drop::text || ':' || title, ',' order by id), '')
       from public.student_board_columns where student_id = target_student),
    (select count(*) || ':' || coalesce(max(created_at)::text, '') from public.workspace_comments where student_id = target_student and task_id is not null),
    (select coalesce(string_agg(d.id::text || ':' || d.qc_status || ':' || d.scan_status || ':' || coalesce(d.reviewed_at::text, '') || ':' || coalesce(d.superseded_at::text, ''), ',' order by d.id), '')
       from public.student_documents d
       join public.student_document_requirements r on r.id = d.requirement_id
      where d.student_id = target_student and r.requirement_kind = 'task')
  )) into stamp;
  return stamp;
end;
$$;
revoke all on function public.loopboard_board_version(uuid) from public, anon;
grant execute on function public.loopboard_board_version(uuid) to authenticated;
