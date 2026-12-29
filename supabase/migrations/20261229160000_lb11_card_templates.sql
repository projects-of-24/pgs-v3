-- B2 Loopboard: card templates.
--   * A super admin (new permission loopboard.templates.manage, super_admin only) builds reusable
--     sets of cards, e.g. "UK undergraduate".
--   * Any staff member who can manage a student applies a template to that student's board in one
--     go; every card arrives as a DRAFT in Journey Map (B4), so the mentor reviews and publishes.
--   * A template card may ask for a document. A draft cannot hold a document slot (it would show in
--     Upload Your Docs), so the card carries document_on_publish and the slot is made on publish.
--     The same flag lets a mentor tick "Needs a document" on a hand-made draft.

insert into public.staff_permissions(key, label, domain, description) values
  ('loopboard.templates.manage', 'Manage Loopboard templates', 'loopboard',
   'Create, edit and archive the card templates mentors apply to student boards.')
on conflict (key) do update set label = excluded.label, domain = excluded.domain, description = excluded.description;

insert into public.staff_role_permissions(role_id, permission_id)
select role.id, permission.id
from public.staff_roles role
join public.staff_permissions permission on permission.key = 'loopboard.templates.manage'
where role.key = 'super_admin'
on conflict do nothing;

-- 1. Tables ---------------------------------------------------------------------------------
create table if not exists public.loopboard_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  archived_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists loopboard_templates_name_live_uidx
  on public.loopboard_templates (lower(trim(name))) where archived_at is null;

create table if not exists public.loopboard_template_cards (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.loopboard_templates(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 255),
  details text not null default '' check (char_length(details) <= 6000),
  accent text not null default 'none' check (accent in ('none', 'pink', 'purple', 'mint', 'green')),
  needs_document boolean not null default false,
  checklist text[] not null default '{}' check (cardinality(checklist) <= 30),
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists loopboard_template_cards_order_idx
  on public.loopboard_template_cards (template_id, sort_order, created_at);

alter table public.loopboard_templates enable row level security;
alter table public.loopboard_template_cards enable row level security;

-- Staff who work on student boards read live templates; template managers read and write all.
drop policy if exists "staff read loopboard templates" on public.loopboard_templates;
create policy "staff read loopboard templates" on public.loopboard_templates
  for select to authenticated
  using ((archived_at is null and private.has_staff_permission('student_workspace.manage'))
         or private.has_staff_permission('loopboard.templates.manage'));
drop policy if exists "managers write loopboard templates" on public.loopboard_templates;
create policy "managers write loopboard templates" on public.loopboard_templates
  for all to authenticated
  using (private.has_staff_permission('loopboard.templates.manage'))
  with check (private.has_staff_permission('loopboard.templates.manage'));

drop policy if exists "staff read loopboard template cards" on public.loopboard_template_cards;
create policy "staff read loopboard template cards" on public.loopboard_template_cards
  for select to authenticated
  using (private.has_staff_permission('loopboard.templates.manage')
         or (private.has_staff_permission('student_workspace.manage')
             and exists (select 1 from public.loopboard_templates t where t.id = template_id and t.archived_at is null)));
drop policy if exists "managers write loopboard template cards" on public.loopboard_template_cards;
create policy "managers write loopboard template cards" on public.loopboard_template_cards
  for all to authenticated
  using (private.has_staff_permission('loopboard.templates.manage'))
  with check (private.has_staff_permission('loopboard.templates.manage'));

revoke all on public.loopboard_templates, public.loopboard_template_cards from anon;
grant select, insert, update, delete on public.loopboard_templates, public.loopboard_template_cards to authenticated;

-- Template card guard: at most 40 cards; checklist lines trimmed, 1-255 chars, blanks dropped.
create or replace function private.loopboard_template_card_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT'
     and (select count(*) from public.loopboard_template_cards where template_id = new.template_id) >= 40 then
    raise exception 'loopboard_template_full';
  end if;
  new.title := trim(new.title);
  new.checklist := coalesce(array(
    select left(trim(line), 255) from unnest(new.checklist) with ordinality as l(line, n)
    where trim(line) <> '' order by n), '{}');
  if cardinality(new.checklist) > 30 then raise exception 'loopboard_checklist_full'; end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.loopboard_template_card_guard() from public, anon, authenticated;
drop trigger if exists loopboard_template_card_guard on public.loopboard_template_cards;
create trigger loopboard_template_card_guard
  before insert or update on public.loopboard_template_cards
  for each row execute function private.loopboard_template_card_guard();

-- 2. Document on publish --------------------------------------------------------------------
alter table public.student_tasks
  add column if not exists document_on_publish boolean not null default false;

-- Same as 20261229150000 (B3/B4), plus: a card asked to carry a document gets its slot on publish.
create or replace function public.loopboard_set_card_live(target_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare task_row public.student_tasks%rowtype;
begin
  select * into task_row from public.student_tasks where id = target_task for update;
  if task_row.id is null or not private.can_manage_premium_student(task_row.student_id) then
    raise exception 'loopboard_not_found';
  end if;
  if task_row.status = 'live' then return; end if;
  update public.student_tasks
     set status = 'live', document_on_publish = false, updated_by = auth.uid(), updated_at = now()
   where id = task_row.id;
  if task_row.document_on_publish and task_row.document_requirement_id is null then
    perform public.loopboard_set_task_document(task_row.id, true);
  end if;
end;
$$;
revoke all on function public.loopboard_set_card_live(uuid) from public, anon;
grant execute on function public.loopboard_set_card_live(uuid) to authenticated;

-- 3. Apply a template ------------------------------------------------------------------------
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
  if actor is null or not private.can_manage_premium_student(target_student) then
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
