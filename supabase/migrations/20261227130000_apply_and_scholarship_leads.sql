-- The two popups on /scholarship.
--
-- 1. public.apply_pgs_leads: "Apply with PGS" (the "apply with #PGS" strip).
-- 2. public.scholarship_leads: "Scholarships await" ("Let's Find Your Scholarships").
-- 3. public.planning_to_study_dropdown and public.course_level_dropdown: their options, edited by
--    Super Admins at /ops/popups. The scholarship popup's countries are public.country_list_dropdown,
--    shared with the loan popup.
--
-- What the student picked stays here. Zoho gets the contact details and the Lead_Source.
-- Apply after 20261227120000 and before the new code is live.

-- 1 and 2. ── leads: the same columns as loan_leads, plus each popup's own answers ──
do $$
declare
  t record;
begin
  for t in select * from (values
    ('apply_pgs_leads', 'APPLY PGS', array['planning_to_study']),
    ('scholarship_leads', 'SCHOLARSHIP', array['country', 'course_level'])
  ) as v(name, source, answers) loop
    execute format('create table public.%I (
      id uuid primary key default gen_random_uuid(),
      name varchar(120) not null check (length(btrim(name)) > 0),
      email varchar(254) not null check (email ~ ''^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$''),
      phone varchar(32) check (length(btrim(phone)) > 0),
      %s,
      lead_source varchar(40) not null default %L,
      zoho_lead_id varchar(40),
      sync_status varchar(10) not null default ''PENDING''
        check (sync_status in (''PENDING'', ''SUCCESS'', ''FAILED'')),
      sync_error text,
      sync_attempts integer not null default 0,
      synced_at timestamptz,
      email_status varchar(10) not null default ''PENDING''
        check (email_status in (''PENDING'', ''SENT'', ''FAILED'')),
      source_page varchar(120),
      created_at timestamptz not null default now()
    )', t.name,
      (select string_agg(format('%1$I varchar(40) not null check (length(btrim(%1$I)) > 0)', a), ', ' order by n)
         from unnest(t.answers) with ordinality as x(a, n)),
      t.source);
    execute format('create index %I on public.%I (created_at desc)', t.name || '_created_at_idx', t.name);
    execute format('create index %I on public.%I (sync_status)', t.name || '_sync_status_idx', t.name);
    execute format('alter table public.%I enable row level security', t.name);
    execute format('revoke all on public.%I from public, anon, authenticated', t.name);
    execute format('grant select on public.%I to authenticated', t.name);
    execute format('grant all on public.%I to service_role', t.name);
    execute format('create policy "staff read popup leads" on public.%I
      for select to authenticated using (private.has_staff_permission(''leads.read''))', t.name);
  end loop;
end;
$$;
comment on table public.apply_pgs_leads is
  'Apply with PGS popup leads (/scholarship). Synced to Zoho CRM Leads (Lead_Source APPLY PGS) without planning_to_study; notify email via Resend.';
comment on table public.scholarship_leads is
  'Scholarships await popup leads (/scholarship). Synced to Zoho CRM Leads (Lead_Source SCHOLARSHIP) without country and course_level; notify email via Resend.';

-- 3. ── dropdown options: the same shape and rules as public.aiming_dropdown ───
do $$
declare
  t text;
begin
  foreach t in array array['planning_to_study_dropdown', 'course_level_dropdown'] loop
    execute format('create table public.%I (
      id uuid primary key default gen_random_uuid(),
      label varchar(40) not null check (length(btrim(label)) > 0),
      position integer generated always as identity,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )', t);
    execute format('create unique index %I on public.%I (lower(label))', t || '_label_idx', t);
    execute format('create trigger %I before insert or update on public.%I
      for each row execute function private.popup_option_touch()', t || '_touch', t);
    execute format('create trigger %I before delete on public.%I
      for each row execute function private.popup_keep_one_option()', t || '_keep_one', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant select on public.%I to service_role', t);
    execute format('create policy "super admins manage options" on public.%I for all to authenticated
      using (private.lms_is_super_admin()) with check (private.lms_is_super_admin())', t);
  end loop;
end;
$$;
comment on table public.planning_to_study_dropdown is 'Apply with PGS popup: "What are you planning to study?" options, edited at /ops/popups.';
comment on table public.course_level_dropdown is 'Scholarships await popup: course level options, edited at /ops/popups.';
comment on table public.country_list_dropdown is 'Loan and scholarship popups: study country options, edited at /ops/popups.';

-- The first option is already chosen when the popup opens.
insert into public.planning_to_study_dropdown (label) values ('MS/Masters Abroad'), ('MA/Masters Abroad');
insert into public.course_level_dropdown (label) values ('Master’s'), ('Bachelor’s'), ('PhD');
