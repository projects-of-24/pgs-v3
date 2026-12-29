-- B6 Loopboard: quick replies (owner mockup "Loopboard Lab", 2026-12).
--   * Ready-made lines people tap to drop into a card reply, so common answers take one tap:
--       reply_staff   - shown to staff (mentors, fellows, admins) in card threads
--       reply_student - shown to the student in card threads
--       helper        - reasons shown when asking a colleague to help on a board (R2b form)
--     (The mockup's when/where picks come with B8; decline reasons need a decline-reason field first.)
--   * Admins and super admins edit the lists (same permission as tags, loopboard.tags.manage).
--   * Up to 12 lines per list, each 1-160 characters, plain text. Tapping only fills the reply box;
--     the person still edits and sends it, so a quick reply goes through the normal comment rules.

update public.staff_permissions
   set label = 'Manage Loopboard tags and quick replies',
       description = 'Add, rename, recolour and archive Loopboard tags, and edit the quick replies people tap in card threads.'
 where key = 'loopboard.tags.manage';

create table if not exists public.loopboard_snippets (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('reply_staff', 'reply_student', 'helper')),
  body text not null check (char_length(body) between 1 and 160 and body = trim(body) and body !~ '[\r\n]'),
  sort_order integer not null default 0 check (sort_order between 0 and 11),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (kind, sort_order)
);

alter table public.loopboard_snippets enable row level security;

-- The student's list is for everyone signed in; staff lists for staff who work on student boards.
drop policy if exists "read loopboard snippets" on public.loopboard_snippets;
create policy "read loopboard snippets" on public.loopboard_snippets
  for select to authenticated
  using (kind = 'reply_student'
         or private.has_staff_permission('student_workspace.read')
         or private.has_staff_permission('student_workspace.read_all'));

revoke all on public.loopboard_snippets from anon;
revoke insert, update, delete on public.loopboard_snippets from authenticated;
grant select on public.loopboard_snippets to authenticated;

-- Starting lines: the owner mockup's lists (only when a list is still empty).
insert into public.loopboard_snippets (kind, body, sort_order)
select v.kind, v.body, v.ord
from (values
  ('reply_staff', 'Looks good. Move it to Draft phase when you’re ready.', 0),
  ('reply_staff', 'Please attach the PDF here.', 1),
  ('reply_staff', 'Great work, well done!', 2),
  ('reply_staff', 'Let’s go through this on our next call.', 3),
  ('reply_staff', 'I’ve left notes in the document.', 4),
  ('reply_student', 'Done ✓', 0),
  ('reply_student', 'I need help with this.', 1),
  ('reply_student', 'Can we talk on a call?', 2),
  ('reply_student', 'I’ve uploaded the file.', 3),
  ('reply_student', 'I’ll finish this by the weekend.', 4),
  ('helper', 'Second opinion on the shortlist', 0),
  ('helper', 'Covering while I’m away', 1),
  ('helper', 'Visa specialist', 2),
  ('helper', 'Finance specialist', 3)
) as v(kind, body, ord)
where not exists (select 1 from public.loopboard_snippets s where s.kind = v.kind);

-- Replace one list in one go. Returns how many lines it now holds.
create or replace function public.loopboard_save_snippets(snippet_kind text, bodies text[])
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  cleaned text[];
begin
  if auth.uid() is null or not private.has_staff_permission('loopboard.tags.manage') then
    raise exception 'loopboard_tags_forbidden';
  end if;
  if snippet_kind not in ('reply_staff', 'reply_student', 'helper') then
    raise exception 'loopboard_snippet_invalid';
  end if;
  cleaned := coalesce((select array_agg(trim(b) order by ord)
                         from unnest(coalesce(bodies, '{}')) with ordinality as u(b, ord)
                        where trim(coalesce(b, '')) <> ''), '{}');
  if cardinality(cleaned) > 12
     or exists (select 1 from unnest(cleaned) b where char_length(b) > 160 or b ~ '[\r\n]') then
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
