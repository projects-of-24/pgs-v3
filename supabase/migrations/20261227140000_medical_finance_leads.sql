-- The medical pathway finance popup on /purpleusmle, /purpleplab and /purpleamc ("Request it here").
--
-- 1. public.medical_finance_leads: one row per form sent.
-- 2. public.medical_prep_dropdown: the options of "What describes you best?", edited by Super Admins
--    at /ops/popups.
--
-- The answer stays here. Zoho gets the contact details and the Lead_Source.
-- Apply after 20261227130000 and before the new code is live.

-- 1. ── leads: the same columns as apply_pgs_leads, with this popup's own answer ──
create table public.medical_finance_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  prep_stage varchar(40) not null check (length(btrim(prep_stage)) > 0),
  lead_source varchar(40) not null default 'MEDICAL_PATHWAY_FINANCE',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING' check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING' check (email_status in ('PENDING', 'SENT', 'FAILED')),
  source_page varchar(120),
  created_at timestamptz not null default now()
);
create index medical_finance_leads_created_at_idx on public.medical_finance_leads (created_at desc);
create index medical_finance_leads_sync_status_idx on public.medical_finance_leads (sync_status);
alter table public.medical_finance_leads enable row level security;
revoke all on public.medical_finance_leads from public, anon, authenticated;
grant select on public.medical_finance_leads to authenticated;
grant all on public.medical_finance_leads to service_role;
create policy "staff read popup leads" on public.medical_finance_leads
  for select to authenticated using (private.has_staff_permission('leads.read'));
comment on table public.medical_finance_leads is
  'Medical pathway finance popup leads (/purpleusmle, /purpleplab, /purpleamc). Synced to Zoho CRM Leads (Lead_Source MEDICAL_PATHWAY_FINANCE) without prep_stage; notify email via Resend.';

-- 2. ── dropdown options: the same shape and rules as public.planning_to_study_dropdown ──
create table public.medical_prep_dropdown (
  id uuid primary key default gen_random_uuid(),
  label varchar(40) not null check (length(btrim(label)) > 0),
  position integer generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index medical_prep_dropdown_label_idx on public.medical_prep_dropdown (lower(label));
create trigger medical_prep_dropdown_touch before insert or update on public.medical_prep_dropdown
  for each row execute function private.popup_option_touch();
create trigger medical_prep_dropdown_keep_one before delete on public.medical_prep_dropdown
  for each row execute function private.popup_keep_one_option();
alter table public.medical_prep_dropdown enable row level security;
revoke all on public.medical_prep_dropdown from public, anon, authenticated;
grant select, insert, update, delete on public.medical_prep_dropdown to authenticated;
grant select on public.medical_prep_dropdown to service_role;
create policy "super admins manage options" on public.medical_prep_dropdown for all to authenticated
  using (private.lms_is_super_admin()) with check (private.lms_is_super_admin());
comment on table public.medical_prep_dropdown is
  'Medical pathway finance popup: "What describes you best?" options, edited at /ops/popups.';

-- The only option Figma and the old site have. The Super Admin adds the others.
insert into public.medical_prep_dropdown (label) values ('1st year Prep');
