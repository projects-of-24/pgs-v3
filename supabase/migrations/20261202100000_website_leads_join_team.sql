-- Join the Team popup (footer "Join The Team!").
-- Leads are saved here first, then created in Zoho CRM (Leads module, Lead_Source
-- "JOIN THE TEAM"); the returned Zoho id is stored back. sync_status tracks that
-- call so failed syncs can be retried from /admin/leads.
--
-- Writes happen only from the server route (/api/join-team) with the service-role
-- client. Browsers (anon / authenticated) get no direct table access; staff with
-- leads.read can read through RLS.

create table if not exists public.website_leads (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null check (length(btrim(name)) > 0),
  email varchar(254) not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone varchar(32) not null check (length(btrim(phone)) > 0),
  referral_interest varchar(40) not null
    check (referral_interest in ('Reshare Courses', 'Introduce Students', 'University Tie-Up')),
  lead_source varchar(40) not null default 'JOIN THE TEAM',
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

create index if not exists website_leads_created_at_idx on public.website_leads (created_at desc);
create index if not exists website_leads_sync_status_idx on public.website_leads (sync_status);

alter table public.website_leads enable row level security;

-- No direct browser access. Supabase's default privileges grant table rights to
-- anon/authenticated; take them all back, then give staff read only.
revoke all on public.website_leads from public, anon, authenticated;
grant select on public.website_leads to authenticated;
grant all on public.website_leads to service_role;

drop policy if exists "staff read website leads" on public.website_leads;
create policy "staff read website leads"
  on public.website_leads for select to authenticated
  using (private.has_staff_permission('leads.read'));

comment on table public.website_leads is
  'Join the Team popup leads. Synced to Zoho CRM Leads (Lead_Source JOIN THE TEAM); notify email via Resend.';

-- Rate-limit scope for /api/join-team. Same body as 202608130008 with one new row.
create or replace function public.consume_request_rate_limit(request_scope text,request_key_hash text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare maximum_requests integer;window_size interval;current_count integer;request_now timestamptz:=clock_timestamp();
begin
  if request_key_hash!~'^[a-f0-9]{64}$' then raise exception 'invalid rate-limit key';end if;
  select limits.maximum_requests,limits.window_size into maximum_requests,window_size
  from(values
    ('auth.login',10,interval '5 minutes'),('auth.register',5,interval '15 minutes'),
    ('auth.recovery',4,interval '15 minutes'),('auth.password',6,interval '15 minutes'),
    ('public.enquiry',8,interval '1 minute'),('public.lead',8,interval '1 minute'),
    ('public.study-journey',6,interval '5 minutes'),('public.deadline-subscription',5,interval '15 minutes'),
    ('public.join-team',5,interval '15 minutes'),
    ('public.search',60,interval '1 minute'),('upload.avatar',10,interval '10 minutes'),
    ('upload.document',20,interval '15 minutes'),('upload.media',30,interval '15 minutes'),
    ('provider.purchase',120,interval '1 minute')
  )as limits(scope,maximum_requests,window_size)where limits.scope=request_scope;
  if maximum_requests is null then raise exception 'invalid rate-limit scope';end if;
  insert into private.request_rate_limits(scope,key_hash,window_started_at,request_count,updated_at)
  values(request_scope,request_key_hash,request_now,1,request_now)
  on conflict(scope,key_hash)do update set
    window_started_at=case when private.request_rate_limits.window_started_at+window_size<=request_now then request_now else private.request_rate_limits.window_started_at end,
    request_count=case when private.request_rate_limits.window_started_at+window_size<=request_now then 1 else private.request_rate_limits.request_count+1 end,
    updated_at=request_now
  returning request_count into current_count;
  return current_count<=maximum_requests;
end;$$;
revoke all on function public.consume_request_rate_limit(text,text) from public,anon,authenticated;
grant execute on function public.consume_request_rate_limit(text,text) to service_role;
