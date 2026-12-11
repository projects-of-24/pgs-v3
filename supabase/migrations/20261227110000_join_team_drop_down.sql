-- Join the Team popup: the dropdown options, managed by Super Admins (/ops/popups).
--
-- One table per popup, all with this same shape. To add a popup later: create its table the same
-- way and add it to src/features/popups/popup-registry.ts.
--
-- Super Admins write through RLS. Visitors get no table access: GET /api/popups/join-team reads the
-- list on the server.

create or replace function private.popup_option_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.label := btrim(regexp_replace(new.label, '\s+', ' ', 'g'));
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end;
$$;

-- A popup with no options could not be submitted, so the last one cannot be deleted.
create or replace function private.popup_keep_one_option()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_left boolean;
begin
  execute format('lock table %I.%I in share row exclusive mode', tg_table_schema, tg_table_name);
  execute format('select exists (select 1 from %I.%I where id <> $1)', tg_table_schema, tg_table_name)
    into v_left using old.id;
  if not v_left then
    raise exception 'Keep at least one option in the popup.' using errcode = 'P0001';
  end if;
  return old;
end;
$$;

revoke all on function private.popup_option_touch(), private.popup_keep_one_option() from public;

create table public.join_team_drop_down (
  id uuid primary key default gen_random_uuid(),
  -- 40 = website_leads.referral_interest, where the visitor's choice is saved.
  label varchar(40) not null check (length(btrim(label)) > 0),
  position integer generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index join_team_drop_down_label_idx on public.join_team_drop_down (lower(label));

create trigger join_team_drop_down_touch before insert or update on public.join_team_drop_down
  for each row execute function private.popup_option_touch();
create trigger join_team_drop_down_keep_one before delete on public.join_team_drop_down
  for each row execute function private.popup_keep_one_option();

comment on table public.join_team_drop_down is 'Join the Team popup: dropdown options, edited at /ops/popups.';

alter table public.join_team_drop_down enable row level security;
revoke all on public.join_team_drop_down from public, anon, authenticated;
grant select, insert, update, delete on public.join_team_drop_down to authenticated;
grant select on public.join_team_drop_down to service_role;

create policy "super admins manage join team drop down" on public.join_team_drop_down
  for all to authenticated
  using (private.lms_is_super_admin())
  with check (private.lms_is_super_admin());

insert into public.join_team_drop_down (label) values
  ('Reshare Courses'), ('Introduce Students'), ('University Tie-Up');

-- The options are no longer fixed, so the lead keeps whatever valid option was picked.
-- /api/join-team checks the choice against this table before it saves.
alter table public.website_leads drop constraint if exists website_leads_referral_interest_check;
alter table public.website_leads add constraint website_leads_referral_interest_check
  check (length(btrim(referral_interest)) > 0);
