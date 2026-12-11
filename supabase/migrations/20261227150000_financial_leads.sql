-- The financial blueprint popup on /explorecountries ("Request it here").
--
-- 1. public.financial_leads: one row per form sent.
-- 2. public.financial_drop_down: the options of "What describes you best?", edited by Super Admins
--    at /ops/popups.
--
-- The answer stays here. Zoho gets the contact details and the Lead_Source.
-- Apply after 20261227140000 and before the new code is live.

-- 1. ── leads: the same columns as apply_pgs_leads, with this popup's own answer ──
create table public.financial_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  study_stage varchar(40) not null check (length(btrim(study_stage)) > 0),
  lead_source varchar(40) not null default 'FINANCIAL_BLUEPRINTS',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING' check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING' check (email_status in ('PENDING', 'SENT', 'FAILED')),
  source_page varchar(120),
  created_at timestamptz not null default now()
);
create index financial_leads_created_at_idx on public.financial_leads (created_at desc);
create index financial_leads_sync_status_idx on public.financial_leads (sync_status);
alter table public.financial_leads enable row level security;
revoke all on public.financial_leads from public, anon, authenticated;
grant select on public.financial_leads to authenticated;
grant all on public.financial_leads to service_role;
create policy "staff read popup leads" on public.financial_leads
  for select to authenticated using (private.has_staff_permission('leads.read'));
comment on table public.financial_leads is
  'Financial blueprint popup leads (/explorecountries). Synced to Zoho CRM Leads (Lead_Source FINANCIAL_BLUEPRINTS) without study_stage; notify email via Resend.';

-- 2. ── dropdown options: the same shape and rules as public.medical_prep_dropdown ──
create table public.financial_drop_down (
  id uuid primary key default gen_random_uuid(),
  label varchar(40) not null check (length(btrim(label)) > 0),
  position integer generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index financial_drop_down_label_idx on public.financial_drop_down (lower(label));
create trigger financial_drop_down_touch before insert or update on public.financial_drop_down
  for each row execute function private.popup_option_touch();
create trigger financial_drop_down_keep_one before delete on public.financial_drop_down
  for each row execute function private.popup_keep_one_option();
alter table public.financial_drop_down enable row level security;
revoke all on public.financial_drop_down from public, anon, authenticated;
grant select, insert, update, delete on public.financial_drop_down to authenticated;
grant select on public.financial_drop_down to service_role;
create policy "super admins manage options" on public.financial_drop_down for all to authenticated
  using (private.lms_is_super_admin()) with check (private.lms_is_super_admin());
comment on table public.financial_drop_down is
  'Financial blueprint popup: "What describes you best?" options, edited at /ops/popups.';

-- The only option Figma and the old site have. The Super Admin adds the others.
insert into public.financial_drop_down (label) values ('Shortlisting countries');
