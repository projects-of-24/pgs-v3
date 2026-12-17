-- Leads, Popups and Booking Calls as menus a Super Admin can give to anyone (owner, 16 Dec 2026).
-- Edit Permissions gets three more ticks: ops-leads, ops-popups, ops-booking-calls. Like the LMS menus, the tick IS
-- the access: an active Super Admin always has them, anyone else only when ticked, and no role gets them by default.
-- private.has_ops_menu(key) is checked by the pages, the APIs and these row level security rules.
--   ops-leads:         read every Leads tab (popup leads, quick and scholarship calls, join the team).
--   ops-popups:        read and change the popup words and dropdown options (/ops/popups).
--   ops-booking-calls: Booking Calls and Sync from Zoho (read on the server with the service role after the check).

-- 1. ── The keys ────────────────────────────────────────────────────────────
alter table public.staff_nav_grants drop constraint if exists staff_nav_grants_nav_key_check;
alter table public.staff_nav_grants add constraint staff_nav_grants_nav_key_check check (
  nav_key in (
    'ops-students', 'ops-targets', 'ops-team',
    'cms-courses', 'cms-webinar', 'cms-universities', 'cms-testimonial', 'cms-media',
    'lms-teach-dashboard', 'lms-teach-courses', 'lms-teach-discussions', 'lms-teach-ratings',
    'lms-teach-certificates', 'lms-teach-webinars', 'lms-teach-students', 'lms-teach-sales',
    'lms-teach-coupons', 'lms-teach-help',
    'lms-admin-overview', 'lms-admin-template', 'lms-admin-review', 'lms-admin-webinars',
    'lms-admin-courses', 'lms-admin-moderation', 'lms-admin-ratings', 'lms-admin-completion',
    'lms-admin-categories', 'lms-admin-support', 'lms-admin-creators', 'lms-admin-learners',
    'lms-admin-access', 'lms-admin-orders', 'lms-admin-analytics', 'lms-admin-audit',
    -- Admin menus a Super Admin can give
    'ops-leads', 'ops-popups', 'ops-booking-calls'
  )
);

-- The save function, with the three keys added to what it accepts (otherwise unchanged).
CREATE OR REPLACE FUNCTION public.manage_staff_nav_grants(target_user uuid, target_nav_keys text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'lms-admin-access', 'lms-admin-orders', 'lms-admin-analytics', 'lms-admin-audit',
    'ops-leads', 'ops-popups', 'ops-booking-calls'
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
$function$;

-- 2. ── The check ───────────────────────────────────────────────────────────
create or replace function private.has_ops_menu(menu_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select menu_key in ('ops-leads', 'ops-popups', 'ops-booking-calls') and (
    private.lms_is_super_admin()
    or exists (
      select 1
      from public.staff_nav_grants g
      join public.staff_profiles sp on sp.user_id = g.user_id and sp.status = 'active'
      where g.user_id = auth.uid() and g.nav_key = menu_key
    )
  )
$$;
revoke all on function private.has_ops_menu(text) from public, anon;
grant execute on function private.has_ops_menu(text) to authenticated;

-- 3. ── Leads: every tab of /ops/leads ──────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array[
    'join_team_leads', 'loan_leads', 'apply_pgs_leads', 'scholarship_leads', 'medical_finance_leads',
    'financial_leads', 'partnership_leads', 'rotation_enquiry_leads', 'rotation_document_leads', 'call_leads'
  ] loop
    execute format('create policy "leads menu reads leads" on public.%I for select to authenticated using (private.has_ops_menu(''ops-leads''))', t);
  end loop;
end;
$$;

-- 4. ── Popups: words and dropdown options ──────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['popup_content_not_loggedin', 'popup_content_loggedin', 'popup_content_premium'] loop
    execute format('create policy "popups menu reads popup content" on public.%I for select to authenticated using (private.has_ops_menu(''ops-popups''))', t);
    execute format('create policy "popups menu changes popup content" on public.%I for update to authenticated using (private.has_ops_menu(''ops-popups'')) with check (private.has_ops_menu(''ops-popups''))', t);
  end loop;
  foreach t in array array[
    'join_team_drop_down', 'aiming_dropdown', 'country_list_dropdown', 'planning_to_study_dropdown', 'course_level_dropdown',
    'medical_prep_dropdown', 'financial_drop_down', 'partnership_aiming_dropdown', 'rotation_enquiry_aims_dropdown', 'rotation_best_dropdown'
  ] loop
    execute format('create policy "popups menu manages options" on public.%I for all to authenticated using (private.has_ops_menu(''ops-popups'')) with check (private.has_ops_menu(''ops-popups''))', t);
  end loop;
end;
$$;

-- 5. ── Booking Calls ───────────────────────────────────────────────────────
create policy "booking calls menu reads call bookings" on public.call_bookings
  for select to authenticated using (private.has_ops_menu('ops-booking-calls'));
