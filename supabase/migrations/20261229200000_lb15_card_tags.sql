-- B5 Loopboard: tags on cards, as one-tap buttons (owner mockup "Loopboard Lab", 2026-12).
--   * One shared tag list. Admins and super admins (new permission loopboard.tags.manage) add,
--     rename, recolour, reorder and archive tags. Tags are never deleted, so cards keep archived tags.
--     Limits: name 1-24 characters, unique (case ignored); 6 colours; at most 16 active tags.
--   * Up to 6 tags per card. Who can tap tags on a card:
--       staff who manage the student and fellows with an edit grant: any card;
--       the student: only cards they made themselves (their suggestions);
--       everyone else: read only.
--   * Only active tags can be added; an archived tag already on a card stays until someone removes it.
--   * Parents see the tag names on live cards (guardian_student_board).
--   * Every change is written to audit_events.

insert into public.staff_permissions(key, label, domain, description) values
  ('loopboard.tags.manage', 'Manage Loopboard tags', 'loopboard',
   'Add, rename, recolour and archive the tags people tap on Loopboard cards.')
on conflict (key) do update set label = excluded.label, domain = excluded.domain, description = excluded.description;

insert into public.staff_role_permissions(role_id, permission_id)
select role.id, permission.id
from public.staff_roles role
join public.staff_permissions permission on permission.key = 'loopboard.tags.manage'
where role.key in ('super_admin', 'admin')
on conflict do nothing;

-- 1. Tables ---------------------------------------------------------------------------------
create table if not exists public.loopboard_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 24 and name = trim(name)),
  color text not null check (color in ('pink', 'red', 'purple', 'mint', 'green', 'black')),
  active boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists loopboard_tags_name_uidx on public.loopboard_tags (lower(name));

create table if not exists public.loopboard_task_tags (
  task_id uuid not null references public.student_tasks(id) on delete cascade,
  tag_id uuid not null references public.loopboard_tags(id) on delete restrict,
  student_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (task_id, tag_id)
);
create index if not exists loopboard_task_tags_student_idx on public.loopboard_task_tags (student_id);

alter table public.loopboard_tags enable row level security;
alter table public.loopboard_task_tags enable row level security;

-- Tag names and colours are not private: every signed-in user may read the list (the board shows it).
drop policy if exists "signed in read loopboard tags" on public.loopboard_tags;
create policy "signed in read loopboard tags" on public.loopboard_tags
  for select to authenticated using (true);

-- Card tags follow the card: readable exactly when the card itself is readable (student_tasks RLS
-- applies inside the sub-select, so drafts stay hidden from the student).
drop policy if exists "board readers read card tags" on public.loopboard_task_tags;
create policy "board readers read card tags" on public.loopboard_task_tags
  for select to authenticated
  using (exists (select 1 from public.student_tasks t where t.id = task_id and t.student_id = loopboard_task_tags.student_id));

-- No direct writes: only the functions below change tags.
revoke all on public.loopboard_tags, public.loopboard_task_tags from anon;
revoke insert, update, delete on public.loopboard_tags, public.loopboard_task_tags from authenticated;
grant select on public.loopboard_tags, public.loopboard_task_tags to authenticated;

-- 2. Starting tags (owner mockup's proposed list; admins can change them) ---------------------
insert into public.loopboard_tags (name, color, sort_order) values
  ('Important', 'pink', 0),
  ('Urgent', 'red', 1),
  ('Waiting on student', 'purple', 2),
  ('Waiting on university', 'purple', 3),
  ('Documents', 'mint', 4),
  ('Finance', 'green', 5),
  ('Visa', 'green', 6),
  ('Test prep', 'mint', 7),
  ('Needs a call', 'black', 8)
on conflict do nothing;

-- 3. Save the tag list (admins and super admins) ----------------------------------------------
-- tag_rows: [{ "id": uuid|null, "name": text, "color": text, "active": bool }, ...] in display order.
-- Rows not in the list are left as they are (never deleted).
create or replace function public.loopboard_save_tags(tag_rows jsonb)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  row_in jsonb;
  pos integer := 0;
  tag_name text;
  tag_color text;
  tag_active boolean;
  tag_id uuid;
  active_count integer;
begin
  if auth.uid() is null or not private.has_staff_permission('loopboard.tags.manage') then
    raise exception 'loopboard_tags_forbidden';
  end if;
  if jsonb_typeof(tag_rows) is distinct from 'array' or jsonb_array_length(tag_rows) > 60 then
    raise exception 'loopboard_tag_invalid';
  end if;

  for row_in in select value from jsonb_array_elements(tag_rows) loop
    tag_name := trim(coalesce(row_in ->> 'name', ''));
    tag_color := coalesce(row_in ->> 'color', '');
    tag_active := coalesce((row_in ->> 'active')::boolean, true);
    if char_length(tag_name) not between 1 and 24
       or tag_color not in ('pink', 'red', 'purple', 'mint', 'green', 'black') then
      raise exception 'loopboard_tag_invalid';
    end if;
    tag_id := nullif(row_in ->> 'id', '')::uuid;
    if tag_id is null then
      insert into public.loopboard_tags (name, color, active, sort_order, created_by, updated_by)
      values (tag_name, tag_color, tag_active, pos, auth.uid(), auth.uid());
    else
      update public.loopboard_tags
         set name = tag_name, color = tag_color, active = tag_active, sort_order = pos,
             updated_by = auth.uid(), updated_at = now()
       where id = tag_id
         and (name, color, active, sort_order) is distinct from (tag_name, tag_color, tag_active, pos);
      if not found and not exists (select 1 from public.loopboard_tags where id = tag_id) then
        raise exception 'loopboard_tag_invalid';
      end if;
    end if;
    pos := pos + 1;
  end loop;

  select count(*) into active_count from public.loopboard_tags where active;
  if active_count > 16 then
    raise exception 'loopboard_too_many_tags';
  end if;

  perform private.write_audit_event('loopboard.tags.update', auth.uid(), 'loopboard_tags', null, 'succeeded',
    'loopboard', jsonb_build_object('active', active_count, 'rows', jsonb_array_length(tag_rows)), null);
  return active_count;
exception
  when unique_violation then raise exception 'loopboard_tag_duplicate';
end;
$$;
revoke all on function public.loopboard_save_tags(jsonb) from public, anon;
grant execute on function public.loopboard_save_tags(jsonb) to authenticated;

-- 4. Set a card's tags (one tap = the new full set) -------------------------------------------
create or replace function public.loopboard_set_card_tags(target_task uuid, tag_ids uuid[])
returns uuid[]
language plpgsql volatile security definer set search_path = '' as $$
declare
  task_row public.student_tasks;
  wanted uuid[] := coalesce((select array_agg(distinct x) from unnest(coalesce(tag_ids, '{}')) x where x is not null), '{}');
  current_ids uuid[];
  added uuid[];
  removed uuid[];
begin
  select * into task_row from public.student_tasks where id = target_task;
  if not found or auth.uid() is null then
    raise exception 'loopboard_not_found';
  end if;

  -- Who may tap tags on this card (see header). A draft is visible to staff only, so a student
  -- never reaches one; a pending suggestion is the student's own card.
  if not (coalesce(private.loopboard_can_write(task_row.student_id), false)
          or (task_row.student_id = auth.uid() and task_row.created_by = auth.uid()
              and coalesce(private.has_active_premium(task_row.student_id), false))) then
    if coalesce(private.loopboard_can_read(task_row.student_id), false) and
       (task_row.status <> 'draft' or coalesce(private.loopboard_sees_drafts(task_row.student_id), false)) then
      raise exception 'loopboard_tags_forbidden';
    end if;
    raise exception 'loopboard_not_found';
  end if;

  if cardinality(wanted) > 6 then
    raise exception 'loopboard_too_many_card_tags';
  end if;

  select coalesce(array_agg(tag_id), '{}') into current_ids from public.loopboard_task_tags where task_id = target_task;
  added := coalesce((select array_agg(x) from unnest(wanted) x where not (x = any(current_ids))), '{}');
  removed := coalesce((select array_agg(x) from unnest(current_ids) x where not (x = any(wanted))), '{}');

  -- New tags must exist and be active; archived tags already on the card may stay.
  if exists (select 1 from unnest(added) x
              where not exists (select 1 from public.loopboard_tags g where g.id = x and g.active)) then
    raise exception 'loopboard_tag_invalid';
  end if;

  if cardinality(added) = 0 and cardinality(removed) = 0 then
    return wanted;
  end if;

  delete from public.loopboard_task_tags where task_id = target_task and tag_id = any(removed);
  insert into public.loopboard_task_tags (task_id, tag_id, student_id)
  select target_task, x, task_row.student_id from unnest(added) x;
  -- Bump the card so open boards refresh (loopboard_board_version reads updated_at).
  update public.student_tasks set updated_by = auth.uid(), updated_at = now() where id = target_task;

  perform private.write_audit_event('loopboard.card.tags', auth.uid(), 'student_task', target_task::text, 'succeeded',
    'loopboard', jsonb_build_object('student_id', task_row.student_id,
      'added', (select coalesce(jsonb_agg(g.name), '[]'::jsonb) from public.loopboard_tags g where g.id = any(added)),
      'removed', (select coalesce(jsonb_agg(g.name), '[]'::jsonb) from public.loopboard_tags g where g.id = any(removed))), null);
  return wanted;
end;
$$;
revoke all on function public.loopboard_set_card_tags(uuid, uuid[]) from public, anon;
grant execute on function public.loopboard_set_card_tags(uuid, uuid[]) to authenticated;

-- 5. Parents see tag names on live cards (same as 20261229150000, plus 'tags') ----------------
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
        end,
        'tags', coalesce((
          select jsonb_agg(jsonb_build_object('name', g.name, 'color', g.color) order by g.sort_order, g.name)
            from public.loopboard_task_tags tt
            join public.loopboard_tags g on g.id = tt.tag_id
           where tt.task_id = t.id), '[]'::jsonb)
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
