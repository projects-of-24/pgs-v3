-- B1 · checklist inside a Loopboard card.
-- Staff (assigned mentor with manage, or manage_all) add, rename, reorder and remove items through the table
-- (RLS). Students only tick or untick, through loopboard_toggle_check(); they have no write policy.
-- student_id is always copied from the card, never trusted from the caller.

create table if not exists public.student_task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.student_tasks(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 255),
  done boolean not null default false,
  sort_order integer not null default 0,
  done_at timestamptz,
  done_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_task_checklist_items_task_idx
  on public.student_task_checklist_items(task_id, sort_order, created_at);
create index if not exists student_task_checklist_items_student_idx
  on public.student_task_checklist_items(student_id);

alter table public.student_task_checklist_items enable row level security;
revoke all on public.student_task_checklist_items from anon;
grant select, insert, update, delete on public.student_task_checklist_items to authenticated;
grant all on public.student_task_checklist_items to service_role;

drop policy if exists "read checklist of accessible board" on public.student_task_checklist_items;
create policy "read checklist of accessible board" on public.student_task_checklist_items
  for select to authenticated using (private.can_access_premium_student(student_id));
drop policy if exists "staff manage checklist" on public.student_task_checklist_items;
create policy "staff manage checklist" on public.student_task_checklist_items
  for all to authenticated
  using (private.can_manage_premium_student(student_id))
  with check (private.can_manage_premium_student(student_id));

-- student_id follows the card; at most 30 items per card; keep updated_at fresh
create or replace function private.loopboard_checklist_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  select student_id into owner from public.student_tasks where id = new.task_id;
  if owner is null then raise exception 'loopboard_not_found'; end if;
  new.student_id := owner;
  new.body := btrim(new.body);
  if tg_op = 'INSERT' then
    if (select count(*) from public.student_task_checklist_items where task_id = new.task_id) >= 30 then
      raise exception 'loopboard_checklist_full';
    end if;
    new.created_by := auth.uid();
    new.done := false; new.done_at := null; new.done_by := null;
  elsif new.task_id <> old.task_id then
    raise exception 'loopboard_not_found';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists loopboard_checklist_guard on public.student_task_checklist_items;
create trigger loopboard_checklist_guard before insert or update on public.student_task_checklist_items
  for each row execute function private.loopboard_checklist_guard();

-- tick / untick: the card's student or managing staff; same "not found" for missing and forbidden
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
     and not (item.student_id = actor and private.has_active_premium(actor)) then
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

-- refresh fingerprint now also covers checklist items (R5 comment rule kept)
create or replace function public.loopboard_board_version(target_student uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare stamp text;
declare sees_staff boolean;
begin
  if auth.uid() is null or not private.can_access_premium_student(target_student) then
    raise exception 'loopboard_not_found';
  end if;
  sees_staff := private.is_active_mentor(target_student) or private.is_privileged_staff();
  select md5(concat_ws('|',
    (select coalesce(string_agg(id::text || ':' || column_id::text || ':' || sort_order::text || ':' || updated_at::text || ':' || md5(title || coalesce(details, '') || accent), ',' order by id), '')
       from public.student_tasks where student_id = target_student),
    (select coalesce(string_agg(id::text || ':' || student_can_drop::text || ':' || title, ',' order by id), '')
       from public.student_board_columns where student_id = target_student),
    (select count(*) || ':' || coalesce(max(created_at)::text, '') from public.workspace_comments
      where student_id = target_student and task_id is not null
        and (visibility = 'student_visible' or sees_staff)),
    (select coalesce(string_agg(d.id::text || ':' || d.qc_status || ':' || d.scan_status || ':' || coalesce(d.reviewed_at::text, '') || ':' || coalesce(d.superseded_at::text, ''), ',' order by d.id), '')
       from public.student_documents d
       join public.student_document_requirements r on r.id = d.requirement_id
      where d.student_id = target_student and r.requirement_kind = 'task'),
    (select coalesce(string_agg(id::text || ':' || done::text || ':' || updated_at::text, ',' order by id), '')
       from public.student_task_checklist_items where student_id = target_student)
  )) into stamp;
  return stamp;
end;
$$;
revoke all on function public.loopboard_board_version(uuid) from public, anon;
grant execute on function public.loopboard_board_version(uuid) to authenticated;
