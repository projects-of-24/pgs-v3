-- Three popups: Partnership enquiry ("Partner With Us" on /unitieup), Rotation enquiry ("Secure Your
-- Spot Now" on /usmlerotation) and Rotation documents ("Request it here" on /usmlerotation).
--
-- 1. partnership_leads, rotation_enquiry_leads, rotation_document_leads: one row per form sent.
-- 2. partnership_aiming_dropdown, rotation_enquiry_aims_dropdown (switches) and rotation_best_dropdown
--    ("What describes you best?", shared by both rotation popups): edited by Super Admins at /ops/popups.
--
-- The answers stay here. Zoho gets the contact details and the Lead_Source.
-- Apply after 20261227150000 and before the new code is live.

-- 1. ── leads: the same columns as loan_leads, with each popup's own answers ──
create table public.partnership_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  aiming text[] not null default '{}',
  lead_source varchar(40) not null default 'PARTNERSHIP_ENQUIRY',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING' check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING' check (email_status in ('PENDING', 'SENT', 'FAILED')),
  source_page varchar(120),
  created_at timestamptz not null default now()
);
comment on table public.partnership_leads is
  'Partnership enquiry popup leads (/unitieup). Synced to Zoho CRM Leads (Lead_Source PARTNERSHIP_ENQUIRY) without the answers; notify email via Resend.';

create table public.rotation_enquiry_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  aiming text[] not null default '{}',
  describes_best varchar(40) not null check (length(btrim(describes_best)) > 0),
  lead_source varchar(40) not null default 'ROTATION_ENQUIRY',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING' check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING' check (email_status in ('PENDING', 'SENT', 'FAILED')),
  source_page varchar(120),
  created_at timestamptz not null default now()
);
comment on table public.rotation_enquiry_leads is
  'Rotation enquiry popup leads (/usmlerotation). Synced to Zoho CRM Leads (Lead_Source ROTATION_ENQUIRY) without the answers; notify email via Resend.';

create table public.rotation_document_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  describes_best varchar(40) not null check (length(btrim(describes_best)) > 0),
  lead_source varchar(40) not null default 'ROTATION_DOCUMENTS',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING' check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING' check (email_status in ('PENDING', 'SENT', 'FAILED')),
  source_page varchar(120),
  created_at timestamptz not null default now()
);
comment on table public.rotation_document_leads is
  'Rotation documents popup leads (/usmlerotation). Synced to Zoho CRM Leads (Lead_Source ROTATION_DOCUMENTS) without the answers; notify email via Resend.';

do $$
declare
  t text;
begin
  foreach t in array array['partnership_leads', 'rotation_enquiry_leads', 'rotation_document_leads'] loop
    execute format('create index %I on public.%I (created_at desc)', t || '_created_at_idx', t);
    execute format('create index %I on public.%I (sync_status)', t || '_sync_status_idx', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy "staff read popup leads" on public.%I
      for select to authenticated using (private.has_staff_permission(%L))', t, 'leads.read');
  end loop;
end;
$$;

-- 2. ── option lists: the same shape and rules as public.aiming_dropdown ──
do $$
declare
  t text;
begin
  foreach t in array array['partnership_aiming_dropdown', 'rotation_enquiry_aims_dropdown', 'rotation_best_dropdown'] loop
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
comment on table public.partnership_aiming_dropdown is 'Partnership popup: "What are you aiming to sort out?" switches, edited at /ops/popups.';
comment on table public.rotation_enquiry_aims_dropdown is 'Rotation enquiry popup: "What are you aiming to sort out?" switches, edited at /ops/popups.';
comment on table public.rotation_best_dropdown is 'Both rotation popups: "What describes you best?" options, edited at /ops/popups.';

insert into public.partnership_aiming_dropdown (label) values
  ('University Visits'), ('Exchange & Rotation Programs'), ('Student pathways');
-- The phone design leaves out "(USCE)": the popup hides words in brackets on phones.
insert into public.rotation_enquiry_aims_dropdown (label) values
  ('How to get US clinical rotations (USCE)?'), ('Which rotations actually help in Match'),
  ('Timeline for rotations vs Step exams'), ('My profile strength for USCE');
-- Figma shows the first; the second is from the old site.
insert into public.rotation_best_dropdown (label) values ('Pre-Step 1'), ('Pre-Step 2');
