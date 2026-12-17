-- Change password from My profile (student, mentor, admin) also asks for an emailed code (owner, 17 Dec 2026).
-- login_codes gains the purpose 'change'. Nothing else changes: the same table, rules and grants.
alter table public.login_codes drop constraint if exists login_codes_purpose_check;
alter table public.login_codes
  add constraint login_codes_purpose_check check (purpose in ('signin', 'signup', 'reset', 'change'));
