-- Sign-in codes (owner, 17 Dec 2026: "same as OAS"). Every email + password sign in, every student sign up and every
-- forgot password sends a 6-digit code by email; the session only starts once the code is right.
--
-- 1. public.login_codes: one row per code request (the verification code table). Server only: no policies.
-- 2. public.login_password_user(email, password): checks the password against auth.users without starting a
--    session. Server only (service_role).
-- 3. public.login_account(email): an account's id, whether its email is confirmed. Server only.
-- 4. public.login_access_token_hook: Supabase Auth hook that refuses a session started by email + password
--    alone, so the code cannot be skipped by calling Supabase directly. Sessions start from the code
--    (magic link token made by the server), Google, or a password-reset link.

-- 1. ── the code table ──────────────────────────────────────────────────────
create table public.login_codes (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('signin', 'signup', 'reset')),
  surface text not null check (surface in ('student', 'studio', 'workspace', 'guardian')),
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  user_id uuid references auth.users (id) on delete cascade,
  code_hash text not null check (char_length(code_hash) = 64),
  browser_hash text not null check (char_length(browser_hash) = 64),
  next_path text check (next_path is null or (next_path like '/%' and char_length(next_path) <= 500)),
  attempts smallint not null default 0 check (attempts between 0 and 5),
  sends smallint not null default 1 check (sends between 1 and 5),
  expires_at timestamptz not null,
  last_sent_at timestamptz not null default now(),
  verified_at timestamptz,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index login_codes_email_idx on public.login_codes (email, created_at desc);
create index login_codes_created_idx on public.login_codes (created_at);

alter table public.login_codes enable row level security;
revoke all on public.login_codes from anon, authenticated;

comment on table public.login_codes is
  'Email sign-in codes: 6 digits, 10 minutes, 5 wrong tries, a new code after 60 seconds, 5 codes per request. Only hashes are kept; the browser that asked holds the other half (an httpOnly cookie). Server only.';

-- 2. ── password check without a session ────────────────────────────────────
create or replace function public.login_password_user(p_email text, p_password text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from auth.users u
  where u.email = lower(trim(p_email))
    and u.deleted_at is null
    and (u.banned_until is null or u.banned_until < now())
    and u.encrypted_password is not null
    and u.encrypted_password <> ''
    and extensions.crypt(p_password, u.encrypted_password) = u.encrypted_password
  limit 1;
$$;
revoke all on function public.login_password_user(text, text) from public, anon, authenticated;
grant execute on function public.login_password_user(text, text) to service_role;

-- 3. ── account lookup by email ────────────────────────────────────────────
create or replace function public.login_account(p_email text)
returns table (user_id uuid, confirmed boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email_confirmed_at is not null
  from auth.users u
  where u.email = lower(trim(p_email)) and u.deleted_at is null
  limit 1;
$$;
revoke all on function public.login_account(text) from public, anon, authenticated;
grant execute on function public.login_account(text) to service_role;

-- 4. ── no session from a password alone ───────────────────────────────────
create or replace function public.login_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
as $$
begin
  if event ->> 'authentication_method' = 'password' then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Sign in on the PGS website: it emails you a code.'));
  end if;
  return jsonb_build_object('claims', event -> 'claims');
end;
$$;
revoke all on function public.login_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.login_access_token_hook(jsonb) to supabase_auth_admin;
