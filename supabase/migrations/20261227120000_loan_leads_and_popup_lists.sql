-- Check loan eligibility popup (/finance), and the Join the Team leads get their own name.
--
-- 1. public.website_leads becomes public.join_team_leads.
-- 2. public.loan_leads: the same columns for the loan popup, plus what the student is aiming for
--    and the country. Those two stay here; Zoho only gets the contact details and Lead_Source LOAN.
-- 3. public.aiming_dropdown and public.country_list_dropdown: the popup's options, edited by
--    Super Admins at /ops/popups. Same shape and rules as public.join_team_drop_down.
--
-- Apply before the new code is live. The old code keeps working through the website_leads view.

-- 1. ── website_leads → join_team_leads ─────────────────────────────────────
alter table public.website_leads rename to join_team_leads;
alter index public.website_leads_created_at_idx rename to join_team_leads_created_at_idx;
alter index public.website_leads_sync_status_idx rename to join_team_leads_sync_status_idx;
alter policy "staff read website leads" on public.join_team_leads rename to "staff read join team leads";

do $$
declare
  c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.join_team_leads'::regclass and conname like 'website\_leads\_%'
  loop
    execute format('alter table public.join_team_leads rename constraint %I to %I',
      c.conname, replace(c.conname, 'website_leads_', 'join_team_leads_'));
  end loop;
end;
$$;

-- The site that is live while this runs still writes to the old name. Drop this view once the new
-- code is deployed.
create view public.website_leads with (security_invoker = true) as select * from public.join_team_leads;
revoke all on public.website_leads from public, anon, authenticated;
grant select on public.website_leads to authenticated;
grant select, insert, update on public.website_leads to service_role;
comment on view public.website_leads is 'Old name of join_team_leads. Drop after the code that uses join_team_leads is live.';

-- 2. ── loan_leads ──────────────────────────────────────────────────────────
create table public.loan_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) check (length(btrim(phone)) > 0),
  aiming text[] not null default '{}',
  country varchar(40) not null check (length(btrim(country)) > 0),
  lead_source varchar(40) not null default 'LOAN',
  zoho_lead_id varchar(40),
  sync_status varchar(10) not null default 'PENDING'
    check (sync_status in ('PENDING', 'SUCCESS', 'FAILED')),
  sync_error text,
  sync_attempts integer not null default 0,
  synced_at timestamptz,
  email_status varchar(10) not null default 'PENDING'
    check (email_status in ('PENDING', 'SENT', 'FAILED')),
  source_page varchar(120),
  created_at timestamptz not null default now()
);
create index loan_leads_created_at_idx on public.loan_leads (created_at desc);
create index loan_leads_sync_status_idx on public.loan_leads (sync_status);

alter table public.loan_leads enable row level security;
revoke all on public.loan_leads from public, anon, authenticated;
grant select on public.loan_leads to authenticated;
grant all on public.loan_leads to service_role;
create policy "staff read loan leads" on public.loan_leads
  for select to authenticated using (private.has_staff_permission('leads.read'));

comment on table public.loan_leads is
  'Check loan eligibility popup leads. Synced to Zoho CRM Leads (Lead_Source LOAN) without aiming and country; notify email via Resend.';

-- 3. ── dropdown options ────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['aiming_dropdown', 'country_list_dropdown'] loop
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
comment on table public.aiming_dropdown is 'Loan popup: "What are you aiming to sort out?" switches, edited at /ops/popups.';
comment on table public.country_list_dropdown is 'Loan popup: study country options, edited at /ops/popups.';

insert into public.aiming_dropdown (label) values
  ('Am I eligible for a loan?'), ('How much loan can I get?'),
  ('Do I need a co-applicant?'), ('Which banks/NBFCs fit my profile?');

-- The common study destinations first (the first one is preselected), then A to Z.
insert into public.country_list_dropdown (label) values
  ('USA'), ('UK'), ('Canada'), ('Australia'), ('Germany'), ('Ireland'), ('France'), ('New Zealand'),
  ('Afghanistan'), ('Albania'), ('Algeria'), ('Andorra'), ('Angola'), ('Antigua and Barbuda'), ('Argentina'),
  ('Armenia'), ('Austria'), ('Azerbaijan'), ('Bahamas'), ('Bahrain'), ('Bangladesh'), ('Barbados'),
  ('Belarus'), ('Belgium'), ('Belize'), ('Benin'), ('Bhutan'), ('Bolivia'), ('Bosnia and Herzegovina'),
  ('Botswana'), ('Brazil'), ('Brunei'), ('Bulgaria'), ('Burkina Faso'), ('Burundi'), ('Cambodia'),
  ('Cameroon'), ('Cape Verde'), ('Central African Republic'), ('Chad'), ('Chile'), ('China'), ('Colombia'),
  ('Comoros'), ('Congo'), ('Costa Rica'), ('Croatia'), ('Cuba'), ('Cyprus'), ('Czech Republic'),
  ('Democratic Republic of the Congo'), ('Denmark'), ('Djibouti'), ('Dominica'), ('Dominican Republic'),
  ('Ecuador'), ('Egypt'), ('El Salvador'), ('Equatorial Guinea'), ('Eritrea'), ('Estonia'), ('Eswatini'),
  ('Ethiopia'), ('Fiji'), ('Finland'), ('Gabon'), ('Gambia'), ('Georgia'), ('Ghana'), ('Greece'),
  ('Grenada'), ('Guatemala'), ('Guinea'), ('Guinea-Bissau'), ('Guyana'), ('Haiti'), ('Honduras'),
  ('Hong Kong'), ('Hungary'), ('Iceland'), ('India'), ('Indonesia'), ('Iran'), ('Iraq'), ('Israel'),
  ('Italy'), ('Ivory Coast'), ('Jamaica'), ('Japan'), ('Jordan'), ('Kazakhstan'), ('Kenya'), ('Kiribati'),
  ('Kosovo'), ('Kuwait'), ('Kyrgyzstan'), ('Laos'), ('Latvia'), ('Lebanon'), ('Lesotho'), ('Liberia'),
  ('Libya'), ('Liechtenstein'), ('Lithuania'), ('Luxembourg'), ('Madagascar'), ('Malawi'), ('Malaysia'),
  ('Maldives'), ('Mali'), ('Malta'), ('Marshall Islands'), ('Mauritania'), ('Mauritius'), ('Mexico'),
  ('Micronesia'), ('Moldova'), ('Monaco'), ('Mongolia'), ('Montenegro'), ('Morocco'), ('Mozambique'),
  ('Myanmar'), ('Namibia'), ('Nauru'), ('Nepal'), ('Netherlands'), ('Nicaragua'), ('Niger'), ('Nigeria'),
  ('North Korea'), ('North Macedonia'), ('Norway'), ('Oman'), ('Pakistan'), ('Palau'), ('Palestine'),
  ('Panama'), ('Papua New Guinea'), ('Paraguay'), ('Peru'), ('Philippines'), ('Poland'), ('Portugal'),
  ('Qatar'), ('Romania'), ('Russia'), ('Rwanda'), ('Saint Kitts and Nevis'), ('Saint Lucia'),
  ('Saint Vincent and the Grenadines'), ('Samoa'), ('San Marino'), ('Sao Tome and Principe'),
  ('Saudi Arabia'), ('Senegal'), ('Serbia'), ('Seychelles'), ('Sierra Leone'), ('Singapore'), ('Slovakia'),
  ('Slovenia'), ('Solomon Islands'), ('Somalia'), ('South Africa'), ('South Korea'), ('South Sudan'),
  ('Spain'), ('Sri Lanka'), ('Sudan'), ('Suriname'), ('Sweden'), ('Switzerland'), ('Syria'), ('Taiwan'),
  ('Tajikistan'), ('Tanzania'), ('Thailand'), ('Timor-Leste'), ('Togo'), ('Tonga'), ('Trinidad and Tobago'),
  ('Tunisia'), ('Turkey'), ('Turkmenistan'), ('Tuvalu'), ('Uganda'), ('Ukraine'), ('United Arab Emirates'),
  ('Uruguay'), ('Uzbekistan'), ('Vanuatu'), ('Vatican City'), ('Venezuela'), ('Vietnam'), ('Yemen'),
  ('Zambia'), ('Zimbabwe');
