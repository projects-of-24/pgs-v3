begin;
select plan(9);

-- Leads, Popups, Booking Calls as menus a Super Admin can give (20261230110000_ops_menu_grants.sql).
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0540000-0000-4000-8000-00000000000a','authenticated','authenticated','menu-ticked@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0540000-0000-4000-8000-00000000000b','authenticated','authenticated','menu-none@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0540000-0000-4000-8000-00000000000a','mentor','Ticked mentor','active'),
  ('d0540000-0000-4000-8000-00000000000b','mentor','Plain mentor','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0540000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0540000-0000-4000-8000-00000000000a','ops-leads'),
  ('d0540000-0000-4000-8000-00000000000a','ops-popups'),
  ('d0540000-0000-4000-8000-00000000000a','ops-booking-calls');
insert into public.call_leads (id, name, email, audience) values ('00000000-0000-4000-8000-0000000000e1', 'Menu Test', 'menu@example.com', 'anonymous');
insert into public.call_bookings (booking_id, student_name, student_email, start_time) values ('LE-TEST-M1', 'Menu Test', 'menu@example.com', now());

select throws_ok(
  $$insert into public.staff_nav_grants(user_id, nav_key) values ('d0540000-0000-4000-8000-00000000000b','ops-bogus')$$,
  '23514', null, 'only known menu keys are saved'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0540000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
select ok((select count(*) from public.call_leads where id = '00000000-0000-4000-8000-0000000000e1') = 1, 'Leads ticked: reads call leads');
select ok((select count(*) from public.call_bookings where booking_id = 'LE-TEST-M1') = 1, 'Booking Calls ticked: reads call bookings');
select ok((select count(*) from public.popup_content_loggedin where popup = 'quick-call') = 1, 'Popups ticked: reads popup words');
update public.popup_content_loggedin set ready_cta = 'book now' where popup = 'quick-call';
select is((select ready_cta::text from public.popup_content_loggedin where popup = 'quick-call'), 'book now', 'Popups ticked: changes popup words');

select set_config('request.jwt.claims', '{"sub":"d0540000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
select is((select count(*)::int from public.call_leads where id = '00000000-0000-4000-8000-0000000000e1'), 0, 'not ticked: no call leads');
select is((select count(*)::int from public.call_bookings where booking_id = 'LE-TEST-M1'), 0, 'not ticked: no call bookings');
select is((select count(*)::int from public.popup_content_loggedin), 0, 'not ticked: no popup words');
update public.popup_content_loggedin set ready_cta = 'hacked' where popup = 'quick-call';
reset role;
select is((select ready_cta::text from public.popup_content_loggedin where popup = 'quick-call'), 'book now', 'not ticked: cannot change popup words');

select * from finish();
rollback;
