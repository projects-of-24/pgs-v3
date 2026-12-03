-- LMS Phase 4A: Help and support (creator) ↔ Support desk (admin), and the LMS audit log.
-- Tables already exist (Phase 1, RLS on, no browser grants). Everything here goes through
-- security definer functions that check the LMS menu tick first.

create index if not exists lms_support_tickets_creator_idx on public.lms_support_tickets (creator_id, updated_at desc) where not is_deleted;
create index if not exists lms_support_tickets_status_idx on public.lms_support_tickets (status, updated_at desc) where not is_deleted;
create index if not exists lms_support_messages_ticket_idx on public.lms_support_messages (ticket_id, created_at) where not is_deleted;
create index if not exists admin_audit_lms_idx on public.admin_audit_logs (created_at desc) where domain = 'lms';

create or replace function private.lms_clean_text(p_text text, p_label text, p_min int, p_max int)
returns text language plpgsql immutable set search_path = '' as $$
declare
  clean text := btrim(coalesce(p_text, ''));
begin
  if length(clean) < p_min then
    raise exception 'Write the % (at least % characters).', p_label, p_min using errcode = 'P0001';
  end if;
  if length(clean) > p_max then
    raise exception 'The % is too long (at most % characters).', p_label, p_max using errcode = 'P0001';
  end if;
  return clean;
end;
$$;
revoke all on function private.lms_clean_text(text, text, int, int) from public;

create or replace function private.lms_staff_name(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(btrim(sp.display_name), '') from public.staff_profiles sp where sp.user_id = p_user),
    (select u.email::text from auth.users u where u.id = p_user),
    'Unknown'
  )
$$;
revoke all on function private.lms_staff_name(uuid) from public;

-- ── Creator: Help and support ────────────────────────────────────────────────

create or replace function public.lms_teach_ticket_list()
returns table (
  id uuid, number bigint, subject text, course_title text, status text, priority text,
  created_at timestamptz, updated_at timestamptz, last_from text, replies bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-teach-help');
  return query
  select t.id, t.number, t.subject, c.title, t.status, t.priority, t.created_at, t.updated_at,
         (select m.sender_kind from public.lms_support_messages m where m.ticket_id = t.id and not m.is_deleted order by m.created_at desc limit 1),
         (select count(*) from public.lms_support_messages m where m.ticket_id = t.id and not m.is_deleted)
  from public.lms_support_tickets t
  left join public.lms_courses c on c.id = t.course_id
  where t.creator_id = auth.uid() and not t.is_deleted
  order by (t.status in ('resolved', 'closed')), t.updated_at desc;
end;
$$;

create or replace function public.lms_teach_ticket_create(p_subject text, p_details text, p_course uuid, p_priority text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  subject text;
begin
  perform private.lms_require_menu('lms-teach-help');
  if not exists (select 1 from public.staff_profiles sp where sp.user_id = auth.uid()) then
    raise exception 'Only PGS staff can raise LMS tickets.' using errcode = '42501';
  end if;
  subject := private.lms_clean_text(p_subject, 'subject', 3, 160);
  if coalesce(p_priority, 'normal') not in ('low', 'normal', 'high') then
    raise exception 'Pick a priority: low, normal or high.' using errcode = 'P0001';
  end if;
  if p_course is not null and not exists (
    select 1 from public.lms_courses c where c.id = p_course and c.creator_id = auth.uid() and not c.is_deleted
  ) then
    raise exception 'Course not found.' using errcode = 'P0002';
  end if;
  insert into public.lms_support_tickets (creator_id, course_id, subject, details, priority)
  values (auth.uid(), p_course, subject, private.lms_clean_text(p_details, 'details', 10, 8000), coalesce(p_priority, 'normal'))
  returning id into new_id;
  perform private.lms_audit('support.raised', 'lms_support_ticket', new_id::text, format('Raised ticket "%s"', subject));
  return new_id;
end;
$$;

-- One ticket with its messages, for its creator (Help and support) or the Support desk.
create or replace function public.lms_ticket_detail(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t public.lms_support_tickets;
  desk boolean := private.has_lms_menu('lms-admin-support');
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into t from public.lms_support_tickets where id = p_ticket and not is_deleted;
  if t.id is null or not (desk or (t.creator_id = auth.uid() and private.has_lms_menu('lms-teach-help'))) then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', t.id, 'number', t.number, 'subject', t.subject, 'details', t.details,
    'status', t.status, 'priority', t.priority, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'creator_id', t.creator_id, 'creator_name', private.lms_staff_name(t.creator_id),
    'creator_email', (select u.email::text from auth.users u where u.id = t.creator_id),
    'course_id', t.course_id, 'course_title', (select c.title from public.lms_courses c where c.id = t.course_id),
    'assigned_to', t.assigned_to, 'assigned_name', case when t.assigned_to is null then null else private.lms_staff_name(t.assigned_to) end,
    'is_mine', t.creator_id = auth.uid(),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'sender_kind', m.sender_kind, 'sender_name', private.lms_staff_name(m.sender_id),
        'body', m.body, 'at', m.created_at) order by m.created_at)
      from public.lms_support_messages m where m.ticket_id = t.id and not m.is_deleted
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.lms_teach_ticket_reply(p_ticket uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.lms_support_tickets;
begin
  perform private.lms_require_menu('lms-teach-help');
  select * into t from public.lms_support_tickets where id = p_ticket and creator_id = auth.uid() and not is_deleted for update;
  if t.id is null then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  if t.status = 'closed' then
    raise exception 'This ticket is closed. Raise a new one.' using errcode = 'P0001';
  end if;
  insert into public.lms_support_messages (ticket_id, sender_id, sender_kind, body)
  values (t.id, auth.uid(), 'creator', private.lms_clean_text(p_body, 'reply', 1, 8000));
  -- A reply on a resolved ticket opens it again.
  update public.lms_support_tickets set status = case when status = 'resolved' then 'open' else status end, updated_at = now()
  where id = t.id;
  perform private.lms_audit('support.creator_replied', 'lms_support_ticket', t.id::text, format('Replied on ticket #%s', t.number));
end;
$$;

create or replace function public.lms_teach_ticket_close(p_ticket uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.lms_support_tickets;
begin
  perform private.lms_require_menu('lms-teach-help');
  select * into t from public.lms_support_tickets where id = p_ticket and creator_id = auth.uid() and not is_deleted for update;
  if t.id is null then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  if t.status = 'closed' then
    return;
  end if;
  update public.lms_support_tickets set status = 'closed' where id = t.id;
  perform private.lms_audit('support.closed', 'lms_support_ticket', t.id::text, format('Closed ticket #%s', t.number));
end;
$$;

-- ── Admin: Support desk ─────────────────────────────────────────────────────

-- p_view: 'open' (open + in progress, default), 'done' (resolved + closed), 'all'.
create or replace function public.lms_admin_ticket_list(p_view text, p_q text)
returns table (
  id uuid, number bigint, subject text, creator_name text, course_title text, status text, priority text,
  assigned_name text, created_at timestamptz, updated_at timestamptz, last_from text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  perform private.lms_require_menu('lms-admin-support');
  return query
  select t.id, t.number, t.subject, private.lms_staff_name(t.creator_id), c.title, t.status, t.priority,
         case when t.assigned_to is null then null else private.lms_staff_name(t.assigned_to) end,
         t.created_at, t.updated_at,
         (select m.sender_kind from public.lms_support_messages m where m.ticket_id = t.id and not m.is_deleted order by m.created_at desc limit 1)
  from public.lms_support_tickets t
  left join public.lms_courses c on c.id = t.course_id
  where not t.is_deleted
    and case coalesce(p_view, 'open')
          when 'done' then t.status in ('resolved', 'closed')
          when 'all' then true
          else t.status in ('open', 'in_progress')
        end
    and (q is null or t.subject ilike '%' || q || '%' or t.number::text = ltrim(q, '#')
         or private.lms_staff_name(t.creator_id) ilike '%' || q || '%')
  order by case t.priority when 'high' then 0 when 'normal' then 1 else 2 end, t.updated_at desc
  limit 500;
end;
$$;

create or replace function public.lms_admin_ticket_reply(p_ticket uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.lms_support_tickets;
begin
  perform private.lms_require_menu('lms-admin-support');
  select * into t from public.lms_support_tickets where id = p_ticket and not is_deleted for update;
  if t.id is null then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  if t.status = 'closed' then
    raise exception 'This ticket is closed.' using errcode = 'P0001';
  end if;
  insert into public.lms_support_messages (ticket_id, sender_id, sender_kind, body)
  values (t.id, auth.uid(), 'admin', private.lms_clean_text(p_body, 'reply', 1, 8000));
  update public.lms_support_tickets
  set status = case when status = 'open' then 'in_progress' else status end,
      assigned_to = coalesce(assigned_to, auth.uid()),
      updated_at = now()
  where id = t.id;
  perform private.lms_audit('support.answered', 'lms_support_ticket', t.id::text, format('Answered ticket #%s', t.number));
end;
$$;

-- Change status and priority; p_take = true assigns the ticket to the caller.
create or replace function public.lms_admin_ticket_set(p_ticket uuid, p_status text, p_priority text, p_take boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.lms_support_tickets;
  new_status text;
  new_priority text;
begin
  perform private.lms_require_menu('lms-admin-support');
  select * into t from public.lms_support_tickets where id = p_ticket and not is_deleted for update;
  if t.id is null then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  new_status := coalesce(p_status, t.status);
  new_priority := coalesce(p_priority, t.priority);
  if new_status not in ('open', 'in_progress', 'resolved', 'closed') then
    raise exception 'Unknown status.' using errcode = 'P0001';
  end if;
  if new_priority not in ('low', 'normal', 'high') then
    raise exception 'Unknown priority.' using errcode = 'P0001';
  end if;
  update public.lms_support_tickets
  set status = new_status, priority = new_priority,
      assigned_to = case when coalesce(p_take, false) then auth.uid() else assigned_to end
  where id = t.id;
  perform private.lms_audit('support.updated', 'lms_support_ticket', t.id::text,
    format('Ticket #%s: %s, %s priority%s', t.number, replace(new_status, '_', ' '), new_priority,
           case when coalesce(p_take, false) then ', taken' else '' end));
end;
$$;

-- ── Admin: LMS audit log ────────────────────────────────────────────────────

-- Newest first, 50 at a time; pass the last row's created_at as p_before for the next page.
-- p_area: comma list of action areas (the part after "lms."), e.g. 'course,section,lesson'.
create or replace function public.lms_admin_audit_list(p_q text, p_area text, p_before timestamptz)
returns table (
  id uuid, created_at timestamptz, actor_name text, actor_email text, action text,
  entity_type text, entity_id text, summary text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(btrim(coalesce(p_q, '')), '');
  area text := nullif(btrim(coalesce(p_area, '')), '');
begin
  perform private.lms_require_menu('lms-admin-audit');
  if area is not null and area !~ '^[a-z_]{2,40}(,[a-z_]{2,40}){0,9}$' then
    raise exception 'Unknown area.' using errcode = 'P0001';
  end if;
  return query
  select l.id, l.created_at,
         case when l.actor_id is null then 'System' else private.lms_staff_name(l.actor_id) end,
         u.email::text, l.action, l.entity_type, l.entity_id,
         coalesce(l.new_values->>'summary', l.reason, '')
  from public.admin_audit_logs l
  left join auth.users u on u.id = l.actor_id
  where l.domain = 'lms'
    and (p_before is null or l.created_at < p_before)
    and (area is null or split_part(l.action, '.', 2) = any (string_to_array(area, ',')))
    and (q is null or l.new_values->>'summary' ilike '%' || q || '%' or u.email::text ilike '%' || q || '%'
         or private.lms_staff_name(l.actor_id) ilike '%' || q || '%')
  order by l.created_at desc
  limit 50;
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_teach_ticket_list()',
    'public.lms_teach_ticket_create(text, text, uuid, text)',
    'public.lms_ticket_detail(uuid)',
    'public.lms_teach_ticket_reply(uuid, text)',
    'public.lms_teach_ticket_close(uuid)',
    'public.lms_admin_ticket_list(text, text)',
    'public.lms_admin_ticket_reply(uuid, text)',
    'public.lms_admin_ticket_set(uuid, text, text, boolean)',
    'public.lms_admin_audit_list(text, text, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
