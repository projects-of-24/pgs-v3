begin;
select plan(8);

-- Scholarship call (20261230100000_scholarship_call.sql): the Quick Call tables, with the button it came from.
insert into public.call_leads (id, name, email, phone, audience, source_page, lead_source)
values ('00000000-0000-4000-8000-0000000000d1', 'Ravi K', 'ravi@example.com', '+91 98765 43211', 'anonymous', '/scholarship', 'SCHOLARSHIP CALL');
select is((select lead_source::text from public.call_leads where id = '00000000-0000-4000-8000-0000000000d1'), 'SCHOLARSHIP CALL', 'a request can be a scholarship call');
select throws_ok(
  $$insert into public.call_leads (name, email, audience, lead_source) values ('Ravi K', 'ravi@example.com', 'anonymous', 'OTHER CALL')$$,
  '23514', null, 'lead source is QUICK CALL or SCHOLARSHIP CALL'
);

insert into public.call_bookings (booking_id, student_name, student_email, start_time, lead_id, audience, call_from)
values ('LE-TEST-S1', 'Ravi K', 'ravi@example.com', '2026-12-17 06:00:00+00', '00000000-0000-4000-8000-0000000000d1', 'anonymous', 'SCHOLARSHIP CALL');
insert into public.call_bookings (booking_id, student_name, student_email, start_time)
values ('LE-TEST-S2', 'Asha Rao', 'asha@example.com', '2026-12-17 07:00:00+00');
select is((select call_from from public.call_bookings where booking_id = 'LE-TEST-S1'), 'SCHOLARSHIP CALL', 'a booking keeps the button it came from');
select is((select call_from from public.call_bookings where booking_id = 'LE-TEST-S2'), 'QUICK CALL', 'a booking with no button is a quick call');
select throws_ok(
  $$update public.call_bookings set call_from = 'OTHER CALL' where booking_id = 'LE-TEST-S2'$$,
  '23514', null, 'call_from is QUICK CALL or SCHOLARSHIP CALL'
);
select ok(has_column_privilege('authenticated', 'public.call_bookings', 'call_from', 'select'), 'signed-in readers see call_from');

-- The words: one Scholarship Call row per audience, held to the Quick Call rules.
select is(
  (select count(*)::int from (
    select popup from public.popup_content_not_loggedin where popup = 'scholarship-call'
    union all select popup from public.popup_content_loggedin where popup = 'scholarship-call'
    union all select popup from public.popup_content_premium where popup = 'scholarship-call') rows),
  3, 'a scholarship-call words row per audience'
);
select throws_ok(
  $$update public.popup_content_loggedin set ready_cta = '' where popup = 'scholarship-call'$$,
  '23514', null, 'Scholarship Call titles and buttons always have words'
);

select * from finish();
rollback;
