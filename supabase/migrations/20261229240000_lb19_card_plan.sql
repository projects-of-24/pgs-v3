-- B8 Loopboard: the student's "when and where" plan on a card (owner mockup "Loopboard Lab", 2026-12).
--   * Two short fields on a card, plan_when and plan_where (up to 120 characters each), written
--     only by the student on their own board: live cards, and their own pending suggestions.
--     Staff who can read the board see the plan read-only; parents don't see it (the guardian
--     board RPC keeps its own column list, so nothing changes there).
--   * Quick picks the student taps, like quick replies: two more snippet lists, plan_when and
--     plan_where, seeded with the mockup's lines, edited on the same admin page.
--   * The mockup's note: written plans like this raise follow-through (Gollwitzer & Sheeran, 2006).

alter table public.student_tasks
  add column if not exists plan_when text check (plan_when is null or (char_length(plan_when) between 1 and 120 and plan_when !~ '[\r\n]')),
  add column if not exists plan_where text check (plan_where is null or (char_length(plan_where) between 1 and 120 and plan_where !~ '[\r\n]'));

-- Snippet lists: add the two plan lists. Both are for everyone signed in (the student taps them).
alter table public.loopboard_snippets drop constraint if exists loopboard_snippets_kind_check;
alter table public.loopboard_snippets add constraint loopboard_snippets_kind_check
  check (kind in ('reply_staff', 'reply_student', 'helper', 'plan_when', 'plan_where'));

drop policy if exists "read loopboard snippets" on public.loopboard_snippets;
create policy "read loopboard snippets" on public.loopboard_snippets
  for select to authenticated
  using (kind in ('reply_student', 'plan_when', 'plan_where')
         or private.has_staff_permission('student_workspace.read')
         or private.has_staff_permission('student_workspace.read_all'));

insert into public.loopboard_snippets (kind, body, sort_order)
select v.kind, v.body, v.ord
from (values
  ('plan_when', 'Tonight', 0),
  ('plan_when', 'Tomorrow morning', 1),
  ('plan_when', 'This weekend', 2),
  ('plan_when', 'Mon, Wed, Fri evenings', 3),
  ('plan_when', 'Before college', 4),
  ('plan_where', 'Home', 0),
  ('plan_where', 'College library', 1),
  ('plan_where', 'College', 2),
  ('plan_where', 'Café', 3)
) as v(kind, body, ord)
where not exists (select 1 from public.loopboard_snippets s where s.kind = v.kind);

-- Same save function, now accepting the two plan lists.
create or replace function public.loopboard_save_snippets(snippet_kind text, bodies text[])
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  cleaned text[];
begin
  if auth.uid() is null or not private.has_staff_permission('loopboard.tags.manage') then
    raise exception 'loopboard_tags_forbidden';
  end if;
  if snippet_kind not in ('reply_staff', 'reply_student', 'helper', 'plan_when', 'plan_where') then
    raise exception 'loopboard_snippet_invalid';
  end if;
  cleaned := coalesce((select array_agg(trim(b) order by ord)
                         from unnest(coalesce(bodies, '{}')) with ordinality as u(b, ord)
                        where trim(coalesce(b, '')) <> ''), '{}');
  if cardinality(cleaned) > 12
     or exists (select 1 from unnest(cleaned) b
                 where char_length(b) > (case when snippet_kind like 'plan_%' then 120 else 160 end) or b ~ '[\r\n]') then
    raise exception 'loopboard_snippet_invalid';
  end if;

  delete from public.loopboard_snippets where kind = snippet_kind;
  insert into public.loopboard_snippets (kind, body, sort_order, updated_by)
  select snippet_kind, b, (ord - 1)::integer, auth.uid()
    from unnest(cleaned) with ordinality as u(b, ord);

  perform private.write_audit_event('loopboard.snippets.update', auth.uid(), 'loopboard_snippets', snippet_kind, 'succeeded',
    'loopboard', jsonb_build_object('kind', snippet_kind, 'lines', cardinality(cleaned)), null);
  return cardinality(cleaned);
end;
$$;
revoke all on function public.loopboard_save_snippets(text, text[]) from public, anon;
grant execute on function public.loopboard_save_snippets(text, text[]) to authenticated;

-- The student saves their plan. Blank clears a field.
create or replace function public.loopboard_set_card_plan(target_task uuid, new_when text, new_where text)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  task_row public.student_tasks;
  w text := nullif(trim(coalesce(new_when, '')), '');
  l text := nullif(trim(coalesce(new_where, '')), '');
begin
  select * into task_row from public.student_tasks where id = target_task;
  if not found or auth.uid() is null then
    raise exception 'loopboard_not_found';
  end if;

  if task_row.student_id <> auth.uid()
     or not (task_row.status = 'live' or (task_row.status = 'suggested' and task_row.created_by = auth.uid())) then
    -- Staff who can see this card get a plain "only the student" refusal; everyone else, not found.
    if coalesce(private.loopboard_can_read(task_row.student_id), false) and
       (task_row.status <> 'draft' or coalesce(private.loopboard_sees_drafts(task_row.student_id), false)) then
      raise exception 'loopboard_plan_student_only';
    end if;
    raise exception 'loopboard_not_found';
  end if;
  if not coalesce(private.has_active_premium(task_row.student_id), false) then
    raise exception 'loopboard_not_found';
  end if;

  if (w is not null and (char_length(w) > 120 or w ~ '[\r\n]'))
     or (l is not null and (char_length(l) > 120 or l ~ '[\r\n]')) then
    raise exception 'loopboard_plan_invalid';
  end if;

  if w is not distinct from task_row.plan_when and l is not distinct from task_row.plan_where then
    return;
  end if;

  update public.student_tasks
     set plan_when = w, plan_where = l, updated_by = auth.uid(), updated_at = now()
   where id = target_task;

  perform private.write_audit_event('loopboard.card.plan', auth.uid(), 'student_task', target_task::text, 'succeeded',
    'loopboard', jsonb_build_object('student_id', task_row.student_id, 'has_when', w is not null, 'has_where', l is not null), null);
end;
$$;
revoke all on function public.loopboard_set_card_plan(uuid, text, text) from public, anon;
grant execute on function public.loopboard_set_card_plan(uuid, text, text) to authenticated;
