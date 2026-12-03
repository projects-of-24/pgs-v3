-- LMS (Admin) → Teachers and Students, as OAS People → Teachers / Students: every teacher and
-- student with their account, support person and three locks, 20 a page with a search.
-- Anyone with the menu may look; only Super Admin changes support or locks (as OAS).
--
-- PGS sign-in is shared with the rest of PGS, so the first lock is "LMS access", not sign-in:
--   teacher LMS access  → every LMS (Creator) menu is refused (has_lms_menu, lms_my_menus)
--   teacher creation    → new course and duplicate are refused (trigger on lms_courses)
--   teacher new sales, student LMS access / posting / purchases → stored until those features exist
-- A teacher's support person takes their new Help and support tickets.

create table if not exists public.lms_people (
  user_id uuid primary key references auth.users (id) on delete cascade,
  support_id uuid references auth.users (id) on delete set null,
  lock_access boolean not null default false,
  lock_creation boolean not null default false,
  lock_sales boolean not null default false,
  lock_posting boolean not null default false,
  lock_purchases boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.lms_people enable row level security;
revoke all on public.lms_people from anon, authenticated;

create or replace function private.lms_locked(p_user uuid, p_lock text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p_lock
      when 'access' then p.lock_access
      when 'creation' then p.lock_creation
      when 'sales' then p.lock_sales
      when 'posting' then p.lock_posting
      when 'purchases' then p.lock_purchases
    end
    from public.lms_people p where p.user_id = p_user
  ), false)
$$;
revoke all on function private.lms_locked(uuid, text) from public;
grant execute on function private.lms_locked(uuid, text) to authenticated;

-- A teacher whose LMS access is locked loses every LMS (Creator) menu, Super Admin included.
create or replace function private.has_lms_menu(menu_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select menu_key like 'lms-%'
    and not (menu_key like 'lms-teach-%' and private.lms_locked(auth.uid(), 'access'))
    and (
      private.lms_is_super_admin()
      or exists (
        select 1
        from public.staff_nav_grants g
        join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
        where g.user_id = auth.uid() and g.nav_key = menu_key
      )
    )
$$;

create or replace function public.lms_my_menus()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array(
    select k from unnest(
      case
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
    ) as k
    where not (k like 'lms-teach-%' and private.lms_locked(auth.uid(), 'access'))
  ), '{}'::text[])
$$;

-- Course creation lock: covers New course and Duplicate (both insert a course).
create or replace function private.lms_courses_creation_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if private.lms_locked(new.creator_id, 'creation') then
    raise exception 'Course creation is locked for you. Contact the LMS team.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.lms_courses_creation_lock() from public;
drop trigger if exists lms_courses_creation_lock on public.lms_courses;
create trigger lms_courses_creation_lock before insert on public.lms_courses
  for each row execute function private.lms_courses_creation_lock();

-- A new ticket goes to the teacher's support person when one is picked.
create or replace function private.lms_ticket_support_person()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is null then
    new.assigned_to := (select p.support_id from public.lms_people p where p.user_id = new.creator_id);
  end if;
  return new;
end;
$$;
revoke all on function private.lms_ticket_support_person() from public;
drop trigger if exists lms_ticket_support_person on public.lms_support_tickets;
create trigger lms_ticket_support_person before insert on public.lms_support_tickets
  for each row execute function private.lms_ticket_support_person();

-- Who can be picked as support: active staff with the Support desk menu. Nobody = Super Admin.
create or replace function private.lms_support_people()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.user_id, 'name', s.name) order by lower(s.name)), '[]'::jsonb)
  from (
    select sp.user_id, coalesce(nullif(btrim(sp.display_name), ''), u.email::text, 'Unknown') as name
    from public.staff_nav_grants g
    join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
    left join auth.users u on u.id = sp.user_id
    where g.nav_key = 'lms-admin-support'
  ) s
$$;
revoke all on function private.lms_support_people() from public;

create or replace function private.lms_is_teacher(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_profiles sp where sp.user_id = p_user)
    and (
      exists (select 1 from public.staff_nav_grants g where g.user_id = p_user and g.nav_key = 'lms-teach-courses')
      or exists (select 1 from public.lms_courses c where c.creator_id = p_user and not c.is_deleted)
    )
$$;
revoke all on function private.lms_is_teacher(uuid) from public;

create or replace function private.lms_is_student(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.pgs_code is not null)
    and not exists (select 1 from public.staff_profiles sp where sp.user_id = p_user)
$$;
revoke all on function private.lms_is_student(uuid) from public;

-- Teachers: staff with My courses, or who have made a course. 20 a page, by name.
create or replace function public.lms_admin_teacher_page(p_q text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
  result jsonb;
begin
  perform private.lms_require_menu('lms-admin-creators');
  with t as (
    select sp.user_id, coalesce(nullif(btrim(sp.display_name), ''), u.email::text, 'Unknown') as name,
           u.email::text as email, sp.status, sp.created_at as joined_at
    from public.staff_profiles sp
    left join auth.users u on u.id = sp.user_id
    where (
        exists (select 1 from public.staff_nav_grants g where g.user_id = sp.user_id and g.nav_key = 'lms-teach-courses')
        or exists (select 1 from public.lms_courses c where c.creator_id = sp.user_id and not c.is_deleted)
      )
      and (q is null or sp.display_name ilike '%' || q || '%' or u.email ilike '%' || q || '%')
  ), page_rows as (
    select row_number() over (order by lower(t.name), t.user_id) as n, t.*
    from t order by lower(t.name), t.user_id
    offset (pg - 1) * 20 limit 20
  )
  select jsonb_build_object(
    'total', (select count(*) from t),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.user_id, 'name', r.name, 'email', r.email, 'status', r.status, 'joined_at', r.joined_at,
        'support_id', p.support_id,
        'courses', (select count(*) from public.lms_courses c where c.creator_id = r.user_id and not c.is_deleted),
        'locks', jsonb_build_object(
          'access', coalesce(p.lock_access, false),
          'creation', coalesce(p.lock_creation, false),
          'sales', coalesce(p.lock_sales, false))
      ) order by r.n)
      from page_rows r left join public.lms_people p on p.user_id = r.user_id
    ), '[]'::jsonb)
  ) into result;
  return result || jsonb_build_object('page', pg, 'can_edit', private.lms_is_super_admin(), 'support', private.lms_support_people());
end;
$$;

-- Students: PGS students (a PGS code, not staff). 20 a page, most recently active first.
create or replace function public.lms_admin_student_page(p_q text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 100), '');
  pg integer := greatest(coalesce(p_page, 1), 1);
  result jsonb;
begin
  perform private.lms_require_menu('lms-admin-learners');
  with s as (
    select pr.id as user_id, coalesce(nullif(btrim(pr.full_name), ''), u.email::text, 'No name') as name,
           u.email::text as email, pr.pgs_code, u.last_sign_in_at as last_active
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.pgs_code is not null
      and not exists (select 1 from public.staff_profiles sp where sp.user_id = pr.id)
      and (q is null or pr.full_name ilike '%' || q || '%' or pr.pgs_code ilike '%' || q || '%' or u.email ilike '%' || q || '%')
  ), page_rows as (
    select row_number() over (order by s.last_active desc nulls last, lower(s.name), s.user_id) as n, s.*
    from s order by s.last_active desc nulls last, lower(s.name), s.user_id
    offset (pg - 1) * 20 limit 20
  )
  select jsonb_build_object(
    'total', (select count(*) from s),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.user_id, 'name', r.name, 'email', r.email, 'pgs_code', r.pgs_code, 'last_active', r.last_active,
        'support_id', p.support_id,
        'courses', (select count(*) from public.lms_enrolments e where e.student_id = r.user_id and not e.is_deleted),
        'locks', jsonb_build_object(
          'access', coalesce(p.lock_access, false),
          'posting', coalesce(p.lock_posting, false),
          'purchases', coalesce(p.lock_purchases, false))
      ) order by r.n)
      from page_rows r left join public.lms_people p on p.user_id = r.user_id
    ), '[]'::jsonb)
  ) into result;
  return result || jsonb_build_object('page', pg, 'can_edit', private.lms_is_super_admin(), 'support', private.lms_support_people());
end;
$$;

create or replace function private.lms_person_check(p_user uuid, p_kind text)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.lms_is_super_admin() then
    raise exception 'Only Super Admin can change support or locks.' using errcode = '42501';
  end if;
  if p_kind = 'teacher' and private.lms_is_teacher(p_user) then
    return private.lms_staff_name(p_user);
  elsif p_kind = 'student' and private.lms_is_student(p_user) then
    return (select coalesce(nullif(btrim(p.full_name), ''), p.pgs_code) from public.profiles p where p.id = p_user);
  end if;
  raise exception 'Person not found.' using errcode = 'P0002';
end;
$$;
revoke all on function private.lms_person_check(uuid, text) from public;

create or replace function public.lms_admin_person_set_support(p_user uuid, p_kind text, p_support uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  who text := private.lms_person_check(p_user, p_kind);
begin
  if p_support is not null and not exists (
    select 1 from jsonb_array_elements(private.lms_support_people()) e where (e ->> 'id')::uuid = p_support
  ) then
    raise exception 'Pick someone from the support list.' using errcode = 'P0001';
  end if;
  insert into public.lms_people (user_id, support_id, updated_by) values (p_user, p_support, auth.uid())
  on conflict (user_id) do update set support_id = excluded.support_id, updated_at = now(), updated_by = auth.uid();
  perform private.lms_audit('people.support', 'lms_' || p_kind, p_user::text,
    format('%s is looked after by %s', who, case when p_support is null then 'Super Admin (default)' else private.lms_staff_name(p_support) end));
end;
$$;

create or replace function public.lms_admin_person_set_lock(p_user uuid, p_kind text, p_lock text, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  who text := private.lms_person_check(p_user, p_kind);
  on_ boolean := coalesce(p_on, false);
begin
  if not ((p_kind = 'teacher' and p_lock in ('access', 'creation', 'sales'))
       or (p_kind = 'student' and p_lock in ('access', 'posting', 'purchases'))) then
    raise exception 'Unknown lock.' using errcode = 'P0001';
  end if;
  insert into public.lms_people (user_id, updated_by) values (p_user, auth.uid()) on conflict (user_id) do nothing;
  update public.lms_people set
    lock_access = case when p_lock = 'access' then on_ else lock_access end,
    lock_creation = case when p_lock = 'creation' then on_ else lock_creation end,
    lock_sales = case when p_lock = 'sales' then on_ else lock_sales end,
    lock_posting = case when p_lock = 'posting' then on_ else lock_posting end,
    lock_purchases = case when p_lock = 'purchases' then on_ else lock_purchases end,
    updated_at = now(), updated_by = auth.uid()
  where user_id = p_user;
  perform private.lms_audit('people.lock', 'lms_' || p_kind, p_user::text,
    format('%s lock %s for %s', initcap(p_lock), case when on_ then 'on' else 'off' end, who));
end;
$$;

-- My courses: whether New course and Duplicate are open to the caller.
create or replace function public.lms_teach_my_locks()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lms_require_menu('lms-teach-courses');
  return jsonb_build_object('creation', private.lms_locked(auth.uid(), 'creation'));
end;
$$;

do $$
declare fn text;
begin
  foreach fn in array array[
    'public.lms_admin_teacher_page(text, integer)',
    'public.lms_admin_student_page(text, integer)',
    'public.lms_admin_person_set_support(uuid, text, uuid)',
    'public.lms_admin_person_set_lock(uuid, text, text, boolean)',
    'public.lms_teach_my_locks()'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
