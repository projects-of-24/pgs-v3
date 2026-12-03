-- LMS Phase 4B: Completion and certificates (admin) and Certificates (creator), as OAS
-- (00680_completion_rules, 00690_certificate_signatures, 00710_signature_history).
--  • One completion rule row and one certificate template row; LMS admins with the
--    "Completion and certificates" menu read and save them.
--  • A creator uploads a signature; it waits for an LMS admin. A newer upload replaces a waiting
--    one. The newest approved signature is the one on the creator's certificates.
-- Signature images live in the private lms-signatures bucket under {creator_id}/; the API stores
-- the object and the pages show it through short-lived signed links after these functions allow it.

create index if not exists lms_certificate_signatures_creator_idx
  on public.lms_certificate_signatures (creator_id, created_at desc) where not is_deleted;
create index if not exists lms_certificate_signatures_status_idx
  on public.lms_certificate_signatures (status, created_at) where not is_deleted;

-- ── Completion rules and certificate template ───────────────────────────────

create or replace function private.lms_completion_json()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rules', (select jsonb_build_object(
      'progress_counts', r.progress_counts, 'complete_at', r.complete_at,
      'certificate_enabled', r.certificate_enabled, 'certificate_prefix', r.certificate_prefix,
      'access_length', r.access_length, 'access_months', r.access_months,
      'saved', r.updated_by is not null, 'updated_at', r.updated_at)
      from public.lms_completion_rules r where r.id = 1),
    'template', (select jsonb_build_object(
      'title', t.title, 'subtitle', t.subtitle, 'name_line', t.name_line,
      'course_line', t.course_line, 'signature_role', t.signature_role,
      'saved', t.updated_by is not null, 'updated_at', t.updated_at)
      from public.lms_certificate_template t where t.id = 1)
  )
$$;
revoke all on function private.lms_completion_json() from public;

create or replace function public.lms_admin_completion_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-completion');
  return private.lms_completion_json();
end;
$$;

-- Saves the completion rules. Returns the keys that changed.
create or replace function public.lms_admin_completion_save(p_values jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  cur public.lms_completion_rules;
  v_counts text;
  v_at integer;
  v_enabled boolean;
  v_prefix text;
  v_length text;
  v_months integer;
  changed text[] := '{}';
begin
  perform private.lms_require_menu('lms-admin-completion');
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Check the values you entered.' using errcode = 'P0001';
  end if;
  select * into cur from public.lms_completion_rules where id = 1 for update;
  begin
    v_counts := coalesce(p_values ->> 'progress_counts', cur.progress_counts);
    v_at := coalesce((p_values ->> 'complete_at')::integer, cur.complete_at);
    v_enabled := coalesce((p_values ->> 'certificate_enabled')::boolean, cur.certificate_enabled);
    v_prefix := upper(btrim(coalesce(p_values ->> 'certificate_prefix', cur.certificate_prefix)));
    v_length := coalesce(p_values ->> 'access_length', cur.access_length);
    v_months := coalesce((p_values ->> 'access_months')::integer, cur.access_months);
  exception
    when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Check the values you entered.' using errcode = 'P0001';
  end;
  if v_counts not in ('required', 'all') then
    raise exception 'Pick what counts toward progress.' using errcode = 'P0001';
  end if;
  if v_at < 50 or v_at > 100 then
    raise exception 'Complete at is between 50%% and 100%%.' using errcode = 'P0001';
  end if;
  if v_prefix !~ '^[A-Z0-9]{1,12}$' then
    raise exception 'The certificate ID prefix is 1 to 12 letters or numbers.' using errcode = 'P0001';
  end if;
  if v_length not in ('lifetime', 'fixed', 'teacher') then
    raise exception 'Pick an access length.' using errcode = 'P0001';
  end if;
  if v_months < 1 or v_months > 120 then
    raise exception 'A fixed period is 1 to 120 months.' using errcode = 'P0001';
  end if;

  if v_counts <> cur.progress_counts then changed := array_append(changed, 'progress_counts'); end if;
  if v_at <> cur.complete_at then changed := array_append(changed, 'complete_at'); end if;
  if v_enabled <> cur.certificate_enabled then changed := array_append(changed, 'certificate_enabled'); end if;
  if v_prefix <> cur.certificate_prefix then changed := array_append(changed, 'certificate_prefix'); end if;
  if v_length <> cur.access_length then changed := array_append(changed, 'access_length'); end if;
  if v_months <> cur.access_months then changed := array_append(changed, 'access_months'); end if;

  -- The first save is recorded even when nothing changed, so "not saved yet" goes away.
  if cardinality(changed) > 0 or cur.updated_by is null then
    update public.lms_completion_rules
    set progress_counts = v_counts, complete_at = v_at, certificate_enabled = v_enabled,
        certificate_prefix = v_prefix, access_length = v_length, access_months = v_months,
        updated_by = auth.uid()
    where id = 1;
    perform private.lms_audit('completion.saved', 'lms_completion_rules', '1',
      case when cardinality(changed) = 0 then 'Saved the completion rules'
           else 'Changed the completion rules: ' || array_to_string(changed, ', ') end);
  end if;
  return changed;
end;
$$;

-- Saves the certificate wording. Returns the keys that changed.
create or replace function public.lms_admin_certificate_template_save(p_values jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  cur public.lms_certificate_template;
  v_title text;
  v_subtitle text;
  v_name_line text;
  v_course_line text;
  v_role text;
  changed text[] := '{}';
begin
  perform private.lms_require_menu('lms-admin-completion');
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Check the values you entered.' using errcode = 'P0001';
  end if;
  select * into cur from public.lms_certificate_template where id = 1 for update;
  v_title := btrim(coalesce(p_values ->> 'title', cur.title));
  v_subtitle := btrim(coalesce(p_values ->> 'subtitle', cur.subtitle));
  v_name_line := btrim(coalesce(p_values ->> 'name_line', cur.name_line));
  v_course_line := btrim(coalesce(p_values ->> 'course_line', cur.course_line));
  v_role := btrim(coalesce(p_values ->> 'signature_role', cur.signature_role));
  if v_title = '' then raise exception 'Give the certificate a title.' using errcode = 'P0001'; end if;
  if length(v_title) > 40 then raise exception 'Keep the title to 40 characters.' using errcode = 'P0001'; end if;
  if length(v_subtitle) > 60 then raise exception 'Keep the subtitle to 60 characters.' using errcode = 'P0001'; end if;
  if length(v_name_line) > 60 then raise exception 'Keep the line above the name to 60 characters.' using errcode = 'P0001'; end if;
  if length(v_course_line) > 120 then raise exception 'Keep the course line to 120 characters.' using errcode = 'P0001'; end if;
  if length(v_role) > 60 then raise exception 'Keep the role to 60 characters.' using errcode = 'P0001'; end if;

  if v_title <> cur.title then changed := array_append(changed, 'title'); end if;
  if v_subtitle <> cur.subtitle then changed := array_append(changed, 'subtitle'); end if;
  if v_name_line <> cur.name_line then changed := array_append(changed, 'name_line'); end if;
  if v_course_line <> cur.course_line then changed := array_append(changed, 'course_line'); end if;
  if v_role <> cur.signature_role then changed := array_append(changed, 'signature_role'); end if;

  if cardinality(changed) > 0 or cur.updated_by is null then
    update public.lms_certificate_template
    set title = v_title, subtitle = v_subtitle, name_line = v_name_line, course_line = v_course_line,
        signature_role = v_role, updated_by = auth.uid()
    where id = 1;
    perform private.lms_audit('certificate_template.saved', 'lms_certificate_template', '1',
      case when cardinality(changed) = 0 then 'Saved the certificate template'
           else 'Changed the certificate template: ' || array_to_string(changed, ', ') end);
  end if;
  return changed;
end;
$$;

-- ── Creator: signature ──────────────────────────────────────────────────────

create or replace function private.lms_signature_in_use(p_creator uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select s.id from public.lms_certificate_signatures s
  where s.creator_id = p_creator and s.status = 'approved' and not s.is_deleted
  order by s.reviewed_at desc nulls last, s.created_at desc
  limit 1
$$;
revoke all on function private.lms_signature_in_use(uuid) from public;

-- Records a signature the API stored at {creator_id}/{file}. A waiting one before it is replaced.
create or replace function public.lms_teach_signature_add(p_path text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  perform private.lms_require_menu('lms-teach-certificates');
  if not exists (select 1 from public.staff_profiles sp where sp.user_id = auth.uid()) then
    raise exception 'Only PGS staff can add a signature.' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.(png|jpg|webp)$') then
    raise exception 'That signature does not belong to you.' using errcode = 'P0001';
  end if;
  if p_size is null or p_size <= 0 or p_size > 256000 then
    raise exception 'A signature can be up to 250 KB.' using errcode = 'P0001';
  end if;
  update public.lms_certificate_signatures set status = 'replaced'
  where creator_id = auth.uid() and status = 'pending' and not is_deleted;
  insert into public.lms_certificate_signatures (creator_id, storage_path) values (auth.uid(), p_path)
  returning id into new_id;
  perform private.lms_audit('signature.uploaded', 'lms_certificate_signature', new_id::text, 'Uploaded a certificate signature');
  return new_id;
end;
$$;

-- Everything the creator's Certificates page shows.
create or replace function public.lms_teach_signature_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  latest public.lms_certificate_signatures;
  in_use uuid;
begin
  perform private.lms_require_menu('lms-teach-certificates');
  select * into latest from public.lms_certificate_signatures
  where creator_id = auth.uid() and not is_deleted order by created_at desc, (status = 'replaced') limit 1;
  in_use := private.lms_signature_in_use(auth.uid());
  return jsonb_build_object(
    'name', private.lms_staff_name(auth.uid()),
    'enabled', (select certificate_enabled from public.lms_completion_rules where id = 1),
    'prefix', (select certificate_prefix from public.lms_completion_rules where id = 1),
    'latest', case when latest.id is null then null else jsonb_build_object(
      'id', latest.id, 'status', latest.status, 'reason', latest.rejection_reason,
      'path', latest.storage_path, 'created_at', latest.created_at, 'reviewed_at', latest.reviewed_at) end,
    'in_use', case when in_use is null then null else (
      select jsonb_build_object('id', s.id, 'path', s.storage_path, 'reviewed_at', s.reviewed_at)
      from public.lms_certificate_signatures s where s.id = in_use) end,
    'template', private.lms_completion_json() -> 'template',
    'issued', (select count(*) from public.lms_certificates c where c.creator_id = auth.uid() and not c.is_deleted),
    'courses', (select count(*) from public.lms_courses c where c.creator_id = auth.uid() and not c.is_deleted)
  );
end;
$$;

create or replace function public.lms_teach_signature_history()
returns table (id uuid, status text, reason text, storage_path text, created_at timestamptz, reviewed_at timestamptz, in_use boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  current_id uuid;
begin
  perform private.lms_require_menu('lms-teach-certificates');
  current_id := private.lms_signature_in_use(auth.uid());
  return query
  select s.id, s.status, s.rejection_reason, s.storage_path, s.created_at, s.reviewed_at, s.id = current_id
  from public.lms_certificate_signatures s
  where s.creator_id = auth.uid() and not s.is_deleted
  order by s.created_at desc, (s.status = 'replaced')
  limit 100;
end;
$$;

-- ── Admin: signature approvals ──────────────────────────────────────────────

create or replace function public.lms_admin_signature_list(p_status text)
returns table (
  id uuid, creator_id uuid, creator_name text, creator_email text, status text, reason text,
  storage_path text, created_at timestamptz, reviewed_at timestamptz, reviewer_name text, in_use boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_status text := coalesce(p_status, 'pending');
begin
  perform private.lms_require_menu('lms-admin-completion');
  if v_status not in ('pending', 'approved', 'rejected') then
    raise exception 'Unknown status.' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.creator_id, private.lms_staff_name(s.creator_id), u.email::text, s.status, s.rejection_reason,
         s.storage_path, s.created_at, s.reviewed_at,
         case when s.reviewed_by is null then null else private.lms_staff_name(s.reviewed_by) end,
         s.id = private.lms_signature_in_use(s.creator_id)
  from public.lms_certificate_signatures s
  left join auth.users u on u.id = s.creator_id
  where not s.is_deleted and s.status = v_status
  order by case when v_status = 'pending' then s.created_at end asc, s.reviewed_at desc nulls last, s.created_at desc
  limit 200;
end;
$$;

create or replace function public.lms_admin_signature_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-admin-completion');
  return jsonb_build_object(
    'pending', (select count(*) from public.lms_certificate_signatures where status = 'pending' and not is_deleted),
    'approved', (select count(*) from public.lms_certificate_signatures where status = 'approved' and not is_deleted),
    'rejected', (select count(*) from public.lms_certificate_signatures where status = 'rejected' and not is_deleted)
  );
end;
$$;

-- Approve, or reject with a reason the creator sees. Nobody decides on their own signature
-- (Super Admin excepted), as with course reviews.
create or replace function public.lms_admin_signature_decide(p_id uuid, p_approve boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.lms_certificate_signatures;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform private.lms_require_menu('lms-admin-completion');
  select * into s from public.lms_certificate_signatures where id = p_id and not is_deleted for update;
  if s.id is null then
    raise exception 'Signature not found.' using errcode = 'P0002';
  end if;
  if s.status <> 'pending' then
    raise exception 'This signature has already been decided.' using errcode = 'P0001';
  end if;
  if s.creator_id = auth.uid() and not private.lms_is_super_admin() then
    raise exception 'Someone else approves your own signature.' using errcode = '42501';
  end if;
  if not coalesce(p_approve, false) and (reason is null or length(reason) < 3) then
    raise exception 'Tell the creator why (at least 3 characters).' using errcode = 'P0001';
  end if;
  if length(reason) > 500 then
    raise exception 'Keep the reason to 500 characters.' using errcode = 'P0001';
  end if;
  update public.lms_certificate_signatures
  set status = case when p_approve then 'approved' else 'rejected' end,
      rejection_reason = case when p_approve then null else reason end,
      reviewed_by = auth.uid(), reviewed_at = now()
  where id = s.id;
  perform private.lms_audit(case when p_approve then 'signature.approved' else 'signature.rejected' end,
    'lms_certificate_signature', s.id::text,
    format('%s the signature of %s%s', case when p_approve then 'Approved' else 'Rejected' end,
           private.lms_staff_name(s.creator_id), case when p_approve then '' else ': ' || reason end));
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lms_admin_completion_get()',
    'public.lms_admin_completion_save(jsonb)',
    'public.lms_admin_certificate_template_save(jsonb)',
    'public.lms_teach_signature_add(text, bigint)',
    'public.lms_teach_signature_overview()',
    'public.lms_teach_signature_history()',
    'public.lms_admin_signature_list(text)',
    'public.lms_admin_signature_counts()',
    'public.lms_admin_signature_decide(uuid, boolean, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
