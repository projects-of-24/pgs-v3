-- LMS Phase 1 · Foundation (owner-approved design, Dec 2026).
-- OAS teacher portal → Studio "LMS (Creator)"; OAS admin portal → Studio "LMS (Admin)".
-- Supabase only: Postgres + Storage. No R2, no Cloudflare. VdoCipher video, transcripts = gaps.
--
-- Access model: the Edit Permissions tick IS the access (as OAS user_menus). Each tick is a row in
-- staff_nav_grants with an lms-* key. private.has_lms_menu(key) is true for an active Super Admin,
-- otherwise only when that key is ticked for the caller. Nobody else has LMS menus by default.
--
-- Every lms_ table has RLS on. Browser roles get no write grants; writes go through the security
-- definer functions below (Phase 1: categories, levels, course template), each of which checks the
-- menu tick and writes the existing public.admin_audit_logs (domain 'lms'). Tables used by later phases get their policies in that phase,
-- so until then they are closed to anon/authenticated.
-- creator_id = PGS staff user (staff_profiles.user_id) given LMS (Creator); replaces OAS teacher_id.
-- student_id = PGS student login (profiles.id = auth.users.id).

-- ───────────────────────── 1. Menu keys ─────────────────────────

alter table public.staff_nav_grants drop constraint if exists staff_nav_grants_nav_key_check;
alter table public.staff_nav_grants add constraint staff_nav_grants_nav_key_check check (
  nav_key in (
    'ops-students', 'ops-targets', 'ops-team',
    'cms-courses', 'cms-webinar', 'cms-universities', 'cms-testimonial', 'cms-media',
    -- LMS (Creator) · OAS teacher menus
    'lms-teach-dashboard', 'lms-teach-courses', 'lms-teach-discussions', 'lms-teach-ratings',
    'lms-teach-certificates', 'lms-teach-webinars', 'lms-teach-students', 'lms-teach-sales',
    'lms-teach-coupons', 'lms-teach-help',
    -- LMS (Admin) · OAS admin menus minus User management
    'lms-admin-overview', 'lms-admin-template', 'lms-admin-review', 'lms-admin-webinars',
    'lms-admin-courses', 'lms-admin-moderation', 'lms-admin-ratings', 'lms-admin-completion',
    'lms-admin-categories', 'lms-admin-support', 'lms-admin-creators', 'lms-admin-learners',
    'lms-admin-access', 'lms-admin-orders', 'lms-admin-analytics', 'lms-admin-audit'
  )
);

create or replace function public.manage_staff_nav_grants(
  target_user uuid,
  target_nav_keys text[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed constant text[] := array[
    'ops-students', 'ops-targets', 'ops-team',
    'cms-courses', 'cms-webinar', 'cms-universities', 'cms-testimonial', 'cms-media',
    'lms-teach-dashboard', 'lms-teach-courses', 'lms-teach-discussions', 'lms-teach-ratings',
    'lms-teach-certificates', 'lms-teach-webinars', 'lms-teach-students', 'lms-teach-sales',
    'lms-teach-coupons', 'lms-teach-help',
    'lms-admin-overview', 'lms-admin-template', 'lms-admin-review', 'lms-admin-webinars',
    'lms-admin-courses', 'lms-admin-moderation', 'lms-admin-ratings', 'lms-admin-completion',
    'lms-admin-categories', 'lms-admin-support', 'lms-admin-creators', 'lms-admin-learners',
    'lms-admin-access', 'lms-admin-orders', 'lms-admin-analytics', 'lms-admin-audit'
  ];
  cleaned text[] := '{}'::text[];
  previous text[] := '{}'::text[];
  key text;
  inserted integer := 0;
begin
  if not private.has_staff_permission('roles.manage') then
    raise exception 'forbidden';
  end if;
  if target_user is null then
    raise exception 'forbidden';
  end if;
  if target_user = auth.uid() then
    raise exception 'self role changes are forbidden';
  end if;
  if not exists (
    select 1 from public.staff_profiles sp
    where sp.user_id = target_user and sp.status in ('active', 'suspended')
  ) then
    raise exception 'staff identity not found';
  end if;

  if exists (
    select 1
    from public.staff_role_assignments a
    join public.staff_roles r on r.id = a.role_id
    where a.staff_user_id = target_user
      and a.revoked_at is null
      and r.key = 'super_admin'
  ) then
    raise exception 'forbidden';
  end if;

  select coalesce(array_agg(g.nav_key order by g.nav_key), '{}'::text[])
    into previous
  from public.staff_nav_grants g
  where g.user_id = target_user;

  if target_nav_keys is not null then
    foreach key in array target_nav_keys loop
      if key = any(allowed) and not (key = any(cleaned)) then
        cleaned := array_append(cleaned, key);
      end if;
    end loop;
  end if;

  delete from public.staff_nav_grants where user_id = target_user;

  if array_length(cleaned, 1) is not null then
    insert into public.staff_nav_grants(user_id, nav_key, granted_by)
    select target_user, k, auth.uid()
    from unnest(cleaned) as k;
    get diagnostics inserted = row_count;
  end if;

  perform private.write_audit_event(
    'staff.nav_grants_changed',
    auth.uid(),
    'staff_user',
    target_user::text,
    'succeeded',
    'staff',
    jsonb_build_object(
      'result', 'nav_grants_updated',
      'previous_count', coalesce(array_length(previous, 1), 0),
      'new_count', coalesce(array_length(cleaned, 1), 0),
      'previous_role', array_to_string(previous, ','),
      'new_role', array_to_string(cleaned, ',')
    ),
    null
  );

  return inserted;
end;
$$;

revoke all on function public.manage_staff_nav_grants(uuid, text[]) from public, anon;
grant execute on function public.manage_staff_nav_grants(uuid, text[]) to authenticated;

-- ───────────────────────── 2. Access helpers ─────────────────────────

create or replace function private.lms_is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.staff_profiles sp
    join public.staff_role_assignments a on a.staff_user_id = sp.user_id and a.revoked_at is null
    join public.staff_roles r on r.id = a.role_id
    where sp.user_id = auth.uid() and sp.status = 'active' and r.key = 'super_admin'
  )
$$;

create or replace function private.has_lms_menu(menu_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select menu_key like 'lms-%' and (
    private.lms_is_super_admin()
    or exists (
      select 1
      from public.staff_nav_grants g
      join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
      where g.user_id = auth.uid() and g.nav_key = menu_key
    )
  )
$$;

create or replace function private.has_any_lms_menu()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.lms_is_super_admin()
    or exists (
      select 1
      from public.staff_nav_grants g
      join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
      where g.user_id = auth.uid() and g.nav_key like 'lms-%'
    )
$$;

revoke all on function private.lms_is_super_admin(), private.has_lms_menu(text), private.has_any_lms_menu() from public;
grant execute on function private.lms_is_super_admin(), private.has_lms_menu(text), private.has_any_lms_menu() to authenticated;

-- API helper: which lms-* menus does the caller have (Super Admin → all).
create or replace function public.lms_my_menus()
returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when private.lms_is_super_admin() then array[
      'lms-teach-dashboard', 'lms-teach-courses', 'lms-teach-discussions', 'lms-teach-ratings',
      'lms-teach-certificates', 'lms-teach-webinars', 'lms-teach-students', 'lms-teach-sales',
      'lms-teach-coupons', 'lms-teach-help',
      'lms-admin-overview', 'lms-admin-template', 'lms-admin-review', 'lms-admin-webinars',
      'lms-admin-courses', 'lms-admin-moderation', 'lms-admin-ratings', 'lms-admin-completion',
      'lms-admin-categories', 'lms-admin-support', 'lms-admin-creators', 'lms-admin-learners',
      'lms-admin-access', 'lms-admin-orders', 'lms-admin-analytics', 'lms-admin-audit'
    ]::text[]
    else coalesce((
      select array_agg(g.nav_key order by g.nav_key)
      from public.staff_nav_grants g
      join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
      where g.user_id = auth.uid() and g.nav_key like 'lms-%'
    ), '{}'::text[])
  end
$$;
revoke all on function public.lms_my_menus() from public, anon;
grant execute on function public.lms_my_menus() to authenticated;

create or replace function private.lms_require_menu(menu_key text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_lms_menu(menu_key) then
    raise exception 'You do not have this LMS menu.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.lms_require_menu(text) from public;
grant execute on function private.lms_require_menu(text) to authenticated;

-- updated_at / updated_by on every lms_ table.
create or replace function private.lms_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

-- ───────────────────────── 3. Tables ─────────────────────────
-- Common columns (as OAS): created_at, updated_at, created_by, updated_by, is_deleted.

-- Setup (LMS admin)
create table public.lms_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  position integer not null check (position > 0),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  -- Moving swaps two positions in one statement, so the check waits for the end of it.
  constraint lms_categories_position_key unique (position) deferrable initially immediate
);
create unique index lms_categories_name_key on public.lms_categories (lower(name)) where not is_deleted;

create table public.lms_levels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  description text check (description is null or length(description) <= 300),
  position integer not null check (position > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  constraint lms_levels_position_key unique (position) deferrable initially immediate
);
create unique index lms_levels_name_key on public.lms_levels (lower(name)) where not is_deleted;

create table public.lms_lesson_types (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z_]{2,30}$'),
  name text not null check (btrim(name) <> ''),
  description text,
  position integer not null check (position > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

-- One row: the rules every course must meet before review (OAS course_templates).
create table public.lms_course_template (
  id smallint primary key default 1 check (id = 1),
  name text not null default 'Default course template' check (btrim(name) <> '' and length(name) <= 150),
  description_min_chars integer not null default 40 check (description_min_chars between 0 and 5000),
  outcomes_min integer not null default 1 check (outcomes_min between 0 and 20),
  outcomes_max integer not null default 5 check (outcomes_max between 1 and 20),
  who_its_for_required boolean not null default false,
  thumbnail_required boolean not null default true,
  default_sections text[] not null default array['Introduction', 'Core lessons', 'Project and wrap-up'],
  min_sections integer not null default 1 check (min_sections between 1 and 50),
  min_lessons integer not null default 2 check (min_lessons between 1 and 500),
  required_lessons integer not null default 1 check (required_lessons >= 0),
  free_preview_required boolean not null default true,
  exercises_required boolean not null default false,
  downloads_required boolean not null default false,
  free_courses_allowed boolean not null default true,
  minimum_price numeric(10, 2) not null default 49 check (minimum_price >= 0 and minimum_price <= 1000000),
  approval_mode text not null default 'any_approver' check (approval_mode in ('any_approver', 'super_admin_only')),
  review_frequency text not null default 'first_publish_only'
    check (review_frequency in ('first_publish_only', 'every_change', 'never')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  constraint lms_course_template_outcomes check (outcomes_min <= outcomes_max),
  constraint lms_course_template_required check (required_lessons <= min_lessons),
  constraint lms_course_template_sections check (cardinality(default_sections) <= 20)
);

-- One row: what "completed" means (OAS completion_rules).
create table public.lms_completion_rules (
  id smallint primary key default 1 check (id = 1),
  progress_counts text not null default 'required' check (progress_counts in ('required', 'all')),
  complete_at integer not null default 100 check (complete_at between 1 and 100),
  certificate_enabled boolean not null default true,
  certificate_prefix text not null default 'PGS' check (certificate_prefix ~ '^[A-Z0-9]{1,12}$'),
  access_length text not null default 'lifetime' check (access_length in ('lifetime', 'fixed', 'teacher')),
  access_months integer not null default 12 check (access_months between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

-- One row: certificate wording (OAS certificate_templates).
create table public.lms_certificate_template (
  id smallint primary key default 1 check (id = 1),
  title text not null default 'Certificate' check (btrim(title) <> '' and length(title) <= 40),
  subtitle text not null default 'of Achievement' check (length(subtitle) <= 60),
  name_line text not null default 'Proudly presented to' check (length(name_line) <= 60),
  course_line text not null default 'for completing {course}' check (length(course_line) <= 120),
  signature_role text not null default 'Course creator' check (length(signature_role) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

-- Courses (creator builds, admin reviews)
create table public.lms_courses (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.staff_profiles(user_id),
  category_id uuid references public.lms_categories(id),
  level_id uuid references public.lms_levels(id),
  title text not null check (length(btrim(title)) between 3 and 120 and title = btrim(title)),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 80),
  description text check (description is null or length(description) <= 20000),
  who_its_for text check (who_its_for is null or length(who_its_for) <= 2000),
  thumbnail_path text,
  price numeric(10, 2) not null default 0 check (price >= 0),
  is_free boolean not null default false,
  status text not null default 'draft'
    check (status in ('draft', 'pending_review', 'changes_requested', 'published', 'archived')),
  published_at timestamptz,
  access_type text not null default 'lifetime' check (access_type in ('lifetime', 'fixed')),
  access_months integer check (access_months is null or access_months between 1 and 120),
  current_version_id uuid,
  draft_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  constraint lms_courses_free_price check (not is_free or price = 0)
);
create unique index lms_courses_slug_key on public.lms_courses (slug) where not is_deleted;
create index lms_courses_creator_idx on public.lms_courses (creator_id);

create table public.lms_course_versions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  version_no integer not null check (version_no >= 1),
  status text not null default 'draft'
    check (status in ('draft', 'pending_review', 'changes_requested', 'published', 'superseded', 'discarded')),
  based_on_id uuid references public.lms_course_versions(id),
  title text not null check (length(btrim(title)) between 3 and 120),
  description text,
  who_its_for text,
  price numeric(10, 2) not null default 0 check (price >= 0),
  is_free boolean not null default false,
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  unique (course_id, version_no)
);
alter table public.lms_courses
  add constraint lms_courses_current_version_fk foreign key (current_version_id) references public.lms_course_versions(id) on delete set null,
  add constraint lms_courses_draft_version_fk foreign key (draft_version_id) references public.lms_course_versions(id) on delete set null;

create table public.lms_course_outcomes (
  id uuid primary key default gen_random_uuid(),
  course_version_id uuid not null references public.lms_course_versions(id) on delete cascade,
  outcome_text text not null check (length(btrim(outcome_text)) between 1 and 120),
  display_order integer not null check (display_order > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_course_outcomes_version_idx on public.lms_course_outcomes (course_version_id);

create table public.lms_sections (
  id uuid primary key default gen_random_uuid(),
  course_version_id uuid not null references public.lms_course_versions(id) on delete cascade,
  section_key uuid not null default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 80),
  description text,
  display_order integer not null check (display_order > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_sections_version_idx on public.lms_sections (course_version_id);

create table public.lms_lessons (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.lms_sections(id) on delete cascade,
  course_version_id uuid not null references public.lms_course_versions(id) on delete cascade,
  lesson_key uuid not null default gen_random_uuid(),
  lesson_type_id uuid not null references public.lms_lesson_types(id),
  title text not null check (length(btrim(title)) between 1 and 120),
  body text check (body is null or length(body) <= 50000),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  is_required boolean not null default true,
  is_free_preview boolean not null default false,
  display_order integer not null check (display_order > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_lessons_section_idx on public.lms_lessons (section_id);
create index lms_lessons_version_idx on public.lms_lessons (course_version_id);

create table public.lms_exercises (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lms_lessons(id) on delete cascade,
  course_version_id uuid not null references public.lms_course_versions(id) on delete cascade,
  instructions text check (instructions is null or length(instructions) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_exercises_lesson_idx on public.lms_exercises (lesson_id);

create table public.lms_resources (
  id uuid primary key default gen_random_uuid(),
  course_version_id uuid not null references public.lms_course_versions(id) on delete cascade,
  lesson_id uuid references public.lms_lessons(id) on delete cascade,
  exercise_id uuid references public.lms_exercises(id) on delete cascade,
  resource_type text not null check (resource_type in ('course', 'lesson', 'exercise')),
  title text not null check (length(btrim(title)) between 1 and 160),
  file_name text not null check (length(file_name) between 1 and 255),
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  display_order integer not null default 1 check (display_order > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_resources_version_idx on public.lms_resources (course_version_id);

create table public.lms_review_queue (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  course_version_id uuid not null references public.lms_course_versions(id) on delete cascade,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewer_id uuid references auth.users(id) on delete set null,
  status text not null default 'waiting' check (status in ('waiting', 'in_review', 'approved', 'changes_requested', 'withdrawn')),
  note text check (note is null or length(note) <= 2000),
  comments jsonb not null default '[]'::jsonb,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_review_queue_course_idx on public.lms_review_queue (course_id);

create table public.lms_review_history (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.lms_review_queue(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('submitted', 'claimed', 'approved', 'changes_requested', 'withdrawn', 'commented')),
  note text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_review_history_review_idx on public.lms_review_history (review_id);

-- Learners (PGS students on LMS courses)
create table public.lms_enrolments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  course_version_id uuid references public.lms_course_versions(id) on delete set null,
  creator_id uuid not null references public.staff_profiles(user_id),
  source text not null check (source in ('free', 'given', 'purchase')),
  given_by uuid references auth.users(id) on delete set null,
  reason text check (reason is null or length(reason) <= 500),
  price_paid numeric(10, 2) not null default 0 check (price_paid >= 0),
  access_type text not null default 'lifetime' check (access_type in ('lifetime', 'fixed')),
  access_ends_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create unique index lms_enrolments_student_course_key on public.lms_enrolments (student_id, course_id) where not is_deleted;
create index lms_enrolments_creator_idx on public.lms_enrolments (creator_id);

create table public.lms_lesson_progress (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  lesson_id uuid not null references public.lms_lessons(id) on delete cascade,
  status text not null default 'started' check (status in ('started', 'completed')),
  position_seconds integer not null default 0 check (position_seconds >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  last_viewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  unique (student_id, lesson_id)
);

create table public.lms_certificate_signatures (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.staff_profiles(user_id),
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'replaced')),
  rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_certificate_signatures_creator_idx on public.lms_certificate_signatures (creator_id);

create table public.lms_certificates (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.lms_enrolments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  creator_id uuid not null references public.staff_profiles(user_id),
  signature_id uuid references public.lms_certificate_signatures(id) on delete set null,
  certificate_code text not null unique check (certificate_code ~ '^[A-Z0-9-]{4,40}$'),
  completed_at timestamptz not null,
  downloads integer not null default 0 check (downloads >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

-- Community and support
create table public.lms_course_reviews (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  creator_id uuid not null references public.staff_profiles(user_id),
  rating smallint not null check (rating between 1 and 5),
  review text check (review is null or length(review) <= 4000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'reported')),
  approved_by uuid references auth.users(id) on delete set null,
  report_reason text check (report_reason is null or length(report_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create unique index lms_course_reviews_student_course_key on public.lms_course_reviews (student_id, course_id) where not is_deleted;

create table public.lms_review_replies (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.lms_course_reviews(id) on delete cascade,
  creator_id uuid not null references public.staff_profiles(user_id),
  reply text not null check (length(btrim(reply)) between 1 and 4000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

create table public.lms_discussions (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.lms_discussions(id) on delete cascade,
  course_id uuid not null references public.lms_courses(id) on delete cascade,
  lesson_id uuid references public.lms_lessons(id) on delete set null,
  student_id uuid not null references public.profiles(id) on delete cascade,
  creator_id uuid not null references public.staff_profiles(user_id),
  sender_kind text not null check (sender_kind in ('student', 'creator')),
  title text check (title is null or length(title) <= 160),
  body text not null check (length(btrim(body)) between 1 and 8000),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);
create index lms_discussions_course_idx on public.lms_discussions (course_id);

create table public.lms_webinars (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.staff_profiles(user_id),
  course_id uuid references public.lms_courses(id) on delete set null,
  title text not null check (length(btrim(title)) between 3 and 160),
  description text check (description is null or length(description) <= 8000),
  scheduled_at timestamptz not null,
  duration_mins integer not null default 60 check (duration_mins between 5 and 480),
  max_seats integer check (max_seats is null or max_seats > 0),
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'scheduled', 'live', 'ended', 'cancelled', 'rejected')),
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  -- Pending: meeting provider not chosen yet.
  meeting_provider text,
  meeting_id text,
  join_url text,
  host_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

create table public.lms_webinar_registrations (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.lms_webinars(id) on delete cascade,
  creator_id uuid not null references public.staff_profiles(user_id),
  student_id uuid not null references public.profiles(id) on delete cascade,
  registered_at timestamptz not null default now(),
  cancelled_at timestamptz,
  reminded_at timestamptz,
  attended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false,
  unique (webinar_id, student_id)
);

create table public.lms_support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  creator_id uuid not null references public.staff_profiles(user_id),
  course_id uuid references public.lms_courses(id) on delete set null,
  subject text not null check (length(btrim(subject)) between 3 and 160),
  details text not null check (length(btrim(details)) between 1 and 8000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  assigned_to uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

create table public.lms_support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.lms_support_tickets(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  sender_kind text not null check (sender_kind in ('creator', 'admin')),
  body text not null check (length(btrim(body)) between 1 and 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  is_deleted boolean not null default false
);

-- Audit: no separate LMS audit table. LMS changes go to the existing public.admin_audit_logs
-- with domain = 'lms' (see private.lms_audit below), next to the other Studio audit rows.

-- RLS on, browser grants off, touch trigger on every lms_ table.
do $$
declare
  t text;
begin
  foreach t in array array[
    'lms_categories', 'lms_levels', 'lms_lesson_types', 'lms_course_template', 'lms_completion_rules',
    'lms_certificate_template', 'lms_courses', 'lms_course_versions', 'lms_course_outcomes', 'lms_sections',
    'lms_lessons', 'lms_exercises', 'lms_resources', 'lms_review_queue', 'lms_review_history',
    'lms_enrolments', 'lms_lesson_progress', 'lms_certificate_signatures', 'lms_certificates',
    'lms_course_reviews', 'lms_review_replies', 'lms_discussions', 'lms_webinars',
    'lms_webinar_registrations', 'lms_support_tickets', 'lms_support_messages'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.lms_touch()',
      t || '_touch', t
    );
  end loop;
end;
$$;

-- Phase 1 read policies. Setup lists: anyone with an LMS menu (creators pick from them in Phase 2).
grant select on public.lms_categories, public.lms_levels, public.lms_lesson_types, public.lms_course_template,
  public.lms_completion_rules, public.lms_certificate_template to authenticated;

create policy "lms staff read categories" on public.lms_categories
  for select to authenticated using (private.has_any_lms_menu());
create policy "lms staff read levels" on public.lms_levels
  for select to authenticated using (private.has_any_lms_menu());
create policy "lms staff read lesson types" on public.lms_lesson_types
  for select to authenticated using (private.has_any_lms_menu());
create policy "lms staff read course template" on public.lms_course_template
  for select to authenticated using (private.has_any_lms_menu());
create policy "lms staff read completion rules" on public.lms_completion_rules
  for select to authenticated using (private.has_any_lms_menu());
create policy "lms staff read certificate template" on public.lms_certificate_template
  for select to authenticated using (private.has_any_lms_menu());
-- LMS audit rows (domain 'lms') are for Super Admin and people with the LMS audit log tick only
-- (owner decision). audit.read keeps every other admin_audit_logs row, as before.
drop policy if exists "audit readers inspect admin audit" on public.admin_audit_logs;
create policy "audit readers inspect admin audit" on public.admin_audit_logs
  for select to authenticated using (private.has_staff_permission('audit.read') and domain <> 'lms');
drop policy if exists "lms audit readers inspect lms rows" on public.admin_audit_logs;
create policy "lms audit readers inspect lms rows" on public.admin_audit_logs
  for select to authenticated using (domain = 'lms' and private.has_lms_menu('lms-admin-audit'));

-- ───────────────────────── 4. Seed rows ─────────────────────────

insert into public.lms_lesson_types (key, name, description, position) values
  ('article', 'Article', 'Text lesson', 1),
  ('video', 'Video', 'Video lesson (VdoCipher — coming later)', 2),
  ('exercise', 'Exercise', 'Instructions and a file to work on', 3),
  ('download', 'Download', 'A file to download', 4)
on conflict (key) do nothing;

insert into public.lms_levels (name, description, position) values
  ('Beginner', 'No experience needed', 1),
  ('Intermediate', 'Some experience', 2),
  ('Advanced', 'For experienced learners', 3);

insert into public.lms_course_template (id) values (1) on conflict (id) do nothing;
insert into public.lms_completion_rules (id) values (1) on conflict (id) do nothing;
insert into public.lms_certificate_template (id) values (1) on conflict (id) do nothing;

-- ───────────────────────── 5. Storage buckets ─────────────────────────
-- All private; the API hands out short-lived signed links after its own access check.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('lms-thumbnails', 'lms-thumbnails', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('lms-resources', 'lms-resources', false, 52428800, array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'image/jpeg', 'image/png', 'image/webp'
  ]),
  ('lms-signatures', 'lms-signatures', false, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('lms-certificates', 'lms-certificates', false, 5242880, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ───────────────────────── 6. Phase 1 write functions ─────────────────────────

-- Every LMS change: one row in the existing admin_audit_logs, domain 'lms'.
create or replace function private.lms_audit(p_action text, p_entity text, p_entity_id text, p_summary text)
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_audit_logs (actor_id, action, domain, entity_type, entity_id, new_values)
  values (auth.uid(), 'lms.' || p_action, 'lms', p_entity, p_entity_id, jsonb_build_object('summary', left(p_summary, 1000)))
$$;
revoke all on function private.lms_audit(text, text, text, text) from public;

-- A clean name, or a refusal in words for people.
create or replace function private.lms_clean_name(p_name text, p_label text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  clean text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if clean = '' then
    raise exception 'Give the % a name.', p_label using errcode = 'P0001';
  end if;
  if length(clean) > 60 then
    raise exception 'Keep the % name to 60 characters.', p_label using errcode = 'P0001';
  end if;
  return clean;
end;
$$;
revoke all on function private.lms_clean_name(text, text) from public;

-- Categories
create or replace function public.lms_category_create(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing text;
  clean text;
  new_id uuid;
begin
  perform private.lms_require_menu('lms-admin-categories');
  clean := private.lms_clean_name(p_name, 'category');
  select c.name into existing from public.lms_categories c where lower(c.name) = lower(clean) and not c.is_deleted;
  if existing is not null then
    raise exception 'There is already a category called %.', existing using errcode = 'P0001';
  end if;
  lock table public.lms_categories in share row exclusive mode;
  insert into public.lms_categories (name, position)
  values (clean, coalesce((select max(position) from public.lms_categories), 0) + 1)
  returning id into new_id;
  perform private.lms_audit('category.created', 'lms_categories', new_id::text, 'Added category "' || clean || '"');
  return new_id;
end;
$$;

create or replace function public.lms_category_rename(p_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  existing text;
  clean text;
  old_name text;
begin
  perform private.lms_require_menu('lms-admin-categories');
  clean := private.lms_clean_name(p_name, 'category');
  select name into old_name from public.lms_categories where id = p_id and not is_deleted for update;
  if not found then
    raise exception 'That category no longer exists.' using errcode = 'P0002';
  end if;
  if old_name = clean then
    return;
  end if;
  select c.name into existing from public.lms_categories c where lower(c.name) = lower(clean) and c.id <> p_id and not c.is_deleted;
  if existing is not null then
    raise exception 'There is already a category called %.', existing using errcode = 'P0001';
  end if;
  update public.lms_categories set name = clean where id = p_id;
  perform private.lms_audit('category.renamed', 'lms_categories', p_id::text, 'Renamed "' || old_name || '" to "' || clean || '"');
end;
$$;

create or replace function public.lms_category_set_hidden(p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  row_name text;
  was_hidden boolean;
begin
  perform private.lms_require_menu('lms-admin-categories');
  if p_hidden is null then
    raise exception 'Say whether to hide or show it.' using errcode = 'P0001';
  end if;
  select name, is_hidden into row_name, was_hidden from public.lms_categories where id = p_id and not is_deleted for update;
  if not found then
    raise exception 'That category no longer exists.' using errcode = 'P0002';
  end if;
  if was_hidden = p_hidden then
    return;
  end if;
  update public.lms_categories set is_hidden = p_hidden where id = p_id;
  perform private.lms_audit(
    case when p_hidden then 'category.hidden' else 'category.shown' end,
    'lms_categories', p_id::text,
    case when p_hidden then 'Hid' else 'Showed' end || ' category "' || row_name || '"'
  );
end;
$$;

create or replace function public.lms_category_move(p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  my_name text;
  my_pos integer;
  other_id uuid;
  other_pos integer;
begin
  perform private.lms_require_menu('lms-admin-categories');
  if p_direction is null or p_direction not in ('up', 'down') then
    raise exception 'Move up or down.' using errcode = 'P0001';
  end if;
  lock table public.lms_categories in share row exclusive mode;
  select name, position into my_name, my_pos from public.lms_categories where id = p_id and not is_deleted;
  if not found then
    raise exception 'That category no longer exists.' using errcode = 'P0002';
  end if;
  if p_direction = 'up' then
    select id, position into other_id, other_pos from public.lms_categories
    where not is_deleted and position < my_pos order by position desc limit 1;
  else
    select id, position into other_id, other_pos from public.lms_categories
    where not is_deleted and position > my_pos order by position asc limit 1;
  end if;
  if other_id is null then
    return; -- already first / last
  end if;
  update public.lms_categories
    set position = case when id = p_id then other_pos else my_pos end
  where id in (p_id, other_id);
  perform private.lms_audit('category.moved', 'lms_categories', p_id::text, 'Moved category "' || my_name || '" ' || p_direction);
end;
$$;

-- Levels (managed on the Categories page, Levels tab)
create or replace function public.lms_level_create(p_name text, p_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing text;
  clean text;
  descr text := nullif(btrim(coalesce(p_description, '')), '');
  new_id uuid;
begin
  perform private.lms_require_menu('lms-admin-categories');
  clean := private.lms_clean_name(p_name, 'level');
  if descr is not null and length(descr) > 300 then
    raise exception 'Keep the description to 300 characters.' using errcode = 'P0001';
  end if;
  select l.name into existing from public.lms_levels l where lower(l.name) = lower(clean) and not l.is_deleted;
  if existing is not null then
    raise exception 'There is already a level called %.', existing using errcode = 'P0001';
  end if;
  lock table public.lms_levels in share row exclusive mode;
  insert into public.lms_levels (name, description, position)
  values (clean, descr, coalesce((select max(position) from public.lms_levels), 0) + 1)
  returning id into new_id;
  perform private.lms_audit('level.created', 'lms_levels', new_id::text, 'Added level "' || clean || '"');
  return new_id;
end;
$$;

create or replace function public.lms_level_update(p_id uuid, p_name text, p_description text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  existing text;
  clean text;
  descr text := nullif(btrim(coalesce(p_description, '')), '');
  old_name text;
begin
  perform private.lms_require_menu('lms-admin-categories');
  clean := private.lms_clean_name(p_name, 'level');
  if descr is not null and length(descr) > 300 then
    raise exception 'Keep the description to 300 characters.' using errcode = 'P0001';
  end if;
  select name into old_name from public.lms_levels where id = p_id and not is_deleted for update;
  if not found then
    raise exception 'That level no longer exists.' using errcode = 'P0002';
  end if;
  select l.name into existing from public.lms_levels l where lower(l.name) = lower(clean) and l.id <> p_id and not l.is_deleted;
  if existing is not null then
    raise exception 'There is already a level called %.', existing using errcode = 'P0001';
  end if;
  update public.lms_levels set name = clean, description = descr where id = p_id;
  perform private.lms_audit('level.updated', 'lms_levels', p_id::text,
    case when old_name = clean then 'Updated level "' || clean || '"'
         else 'Renamed level "' || old_name || '" to "' || clean || '"' end);
end;
$$;

create or replace function public.lms_level_move(p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  my_name text;
  my_pos integer;
  other_id uuid;
  other_pos integer;
begin
  perform private.lms_require_menu('lms-admin-categories');
  if p_direction is null or p_direction not in ('up', 'down') then
    raise exception 'Move up or down.' using errcode = 'P0001';
  end if;
  lock table public.lms_levels in share row exclusive mode;
  select name, position into my_name, my_pos from public.lms_levels where id = p_id and not is_deleted;
  if not found then
    raise exception 'That level no longer exists.' using errcode = 'P0002';
  end if;
  if p_direction = 'up' then
    select id, position into other_id, other_pos from public.lms_levels
    where not is_deleted and position < my_pos order by position desc limit 1;
  else
    select id, position into other_id, other_pos from public.lms_levels
    where not is_deleted and position > my_pos order by position asc limit 1;
  end if;
  if other_id is null then
    return;
  end if;
  update public.lms_levels
    set position = case when id = p_id then other_pos else my_pos end
  where id in (p_id, other_id);
  perform private.lms_audit('level.moved', 'lms_levels', p_id::text, 'Moved level "' || my_name || '" ' || p_direction);
end;
$$;

-- Course template: p_values holds only the fields to change (the API checks types first).
-- Returns the names of the fields that changed.
create or replace function public.lms_course_template_save(p_values jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  editable constant text[] := array[
    'name', 'description_min_chars', 'outcomes_min', 'outcomes_max', 'who_its_for_required',
    'thumbnail_required', 'default_sections', 'min_sections', 'min_lessons', 'required_lessons',
    'free_preview_required', 'exercises_required', 'downloads_required', 'free_courses_allowed',
    'minimum_price', 'approval_mode', 'review_frequency'
  ];
  before_json jsonb;
  after_json jsonb;
  k text;
  changed text[] := '{}';
  sections text[];
begin
  perform private.lms_require_menu('lms-admin-template');
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Check what you sent.' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_values) loop
    if not (k = any(editable)) then
      raise exception 'Unknown field: %', k using errcode = 'P0001';
    end if;
  end loop;

  select to_jsonb(t) into before_json from public.lms_course_template t where id = 1 for update;
  if before_json is null then
    insert into public.lms_course_template (id) values (1);
    select to_jsonb(t) into before_json from public.lms_course_template t where id = 1;
  end if;

  if p_values ? 'default_sections' then
    if jsonb_typeof(p_values -> 'default_sections') <> 'array' then
      raise exception 'Default sections must be a list.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(btrim(v) order by ord), '{}')
      into sections
    from jsonb_array_elements_text(p_values -> 'default_sections') with ordinality as e(v, ord)
    where btrim(v) <> '';
    if exists (select 1 from unnest(sections) s where length(s) > 80) then
      raise exception 'Keep each default section to 80 characters.' using errcode = 'P0001';
    end if;
  end if;

  begin
    update public.lms_course_template t set
      name = case when p_values ? 'name' then btrim(p_values ->> 'name') else t.name end,
      description_min_chars = coalesce((p_values ->> 'description_min_chars')::integer, t.description_min_chars),
      outcomes_min = coalesce((p_values ->> 'outcomes_min')::integer, t.outcomes_min),
      outcomes_max = coalesce((p_values ->> 'outcomes_max')::integer, t.outcomes_max),
      who_its_for_required = coalesce((p_values ->> 'who_its_for_required')::boolean, t.who_its_for_required),
      thumbnail_required = coalesce((p_values ->> 'thumbnail_required')::boolean, t.thumbnail_required),
      default_sections = case when p_values ? 'default_sections' then sections else t.default_sections end,
      min_sections = coalesce((p_values ->> 'min_sections')::integer, t.min_sections),
      min_lessons = coalesce((p_values ->> 'min_lessons')::integer, t.min_lessons),
      required_lessons = coalesce((p_values ->> 'required_lessons')::integer, t.required_lessons),
      free_preview_required = coalesce((p_values ->> 'free_preview_required')::boolean, t.free_preview_required),
      exercises_required = coalesce((p_values ->> 'exercises_required')::boolean, t.exercises_required),
      downloads_required = coalesce((p_values ->> 'downloads_required')::boolean, t.downloads_required),
      free_courses_allowed = coalesce((p_values ->> 'free_courses_allowed')::boolean, t.free_courses_allowed),
      minimum_price = coalesce((p_values ->> 'minimum_price')::numeric(10, 2), t.minimum_price),
      approval_mode = coalesce(p_values ->> 'approval_mode', t.approval_mode),
      review_frequency = coalesce(p_values ->> 'review_frequency', t.review_frequency)
    where t.id = 1;
  exception
    when check_violation then
      raise exception 'Some values are out of range. Check the numbers (for example, "from" must not be more than "to", and required lessons must not be more than minimum lessons).'
        using errcode = 'P0001';
    when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Check the numbers you entered.' using errcode = 'P0001';
  end;

  select to_jsonb(t) into after_json from public.lms_course_template t where id = 1;
  foreach k in array editable loop
    if (before_json -> k) is distinct from (after_json -> k) then
      changed := array_append(changed, k);
    end if;
  end loop;

  if array_length(changed, 1) is not null then
    perform private.lms_audit('course_template.saved', 'lms_course_template', '1',
      'Changed: ' || array_to_string(changed, ', '));
  end if;
  return changed;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.lms_category_create(text)',
    'public.lms_category_rename(uuid, text)',
    'public.lms_category_set_hidden(uuid, boolean)',
    'public.lms_category_move(uuid, text)',
    'public.lms_level_create(text, text)',
    'public.lms_level_update(uuid, text, text)',
    'public.lms_level_move(uuid, text)',
    'public.lms_course_template_save(jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
