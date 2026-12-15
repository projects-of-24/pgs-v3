begin;
select plan(16);

-- Quick Call requests and bookings: only the server writes.
select ok((select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'call_leads'), 'call_leads has row level security');
select ok((select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'call_bookings'), 'call_bookings has row level security');
select ok(not has_table_privilege('anon', 'public.call_leads', 'select'), 'visitors cannot read call leads');
select ok(not has_table_privilege('anon', 'public.call_bookings', 'select'), 'visitors cannot read bookings');
select ok(
  not has_table_privilege('authenticated', 'public.call_leads', 'insert')
  and not has_table_privilege('authenticated', 'public.call_leads', 'update')
  and not has_table_privilege('authenticated', 'public.call_bookings', 'insert')
  and not has_table_privilege('authenticated', 'public.call_bookings', 'update')
  and not has_table_privilege('authenticated', 'public.call_bookings', 'delete'),
  'signed-in users never write requests or bookings'
);
select ok(
  has_column_privilege('authenticated', 'public.call_bookings', 'meeting_url', 'select')
  and not has_column_privilege('authenticated', 'public.call_bookings', 'host_start_url', 'select')
  and not has_column_privilege('authenticated', 'public.call_bookings', 'raw_payload', 'select'),
  'the host start link and Zoho payload stay on the server'
);

-- Rows.
insert into public.call_leads (id, name, email, phone, audience, source_page)
values ('00000000-0000-4000-8000-0000000000c1', 'Asha Rao', 'asha@example.com', '+91 98765 43210', 'anonymous', '/purpleusmle');
select is((select lead_source::text from public.call_leads where id = '00000000-0000-4000-8000-0000000000c1'), 'QUICK CALL', 'lead source is QUICK CALL');
select is((select booked from public.call_leads where id = '00000000-0000-4000-8000-0000000000c1'), false, 'a request starts not booked');
select throws_ok(
  $$insert into public.call_leads (name, email, audience, student_id) values ('Asha Rao', 'asha@example.com', 'anonymous', '00000000-0000-4000-8000-0000000000ff')$$,
  null, null, 'an anonymous request has no student'
);
select throws_ok(
  $$insert into public.call_leads (name, email, audience) values ('Asha Rao', 'asha@example.com', 'premium')$$,
  '23514', null, 'Premium students get no request'
);

insert into public.call_bookings (booking_id, student_name, student_email, mentor_email, start_time, lead_id, audience)
values ('LE-TEST-1', 'Asha Rao', 'asha@example.com', 'admin@example.com', '2026-12-17 06:00:00+00', '00000000-0000-4000-8000-0000000000c1', 'anonymous');
select is((select duration_minutes from public.call_bookings where booking_id = 'LE-TEST-1'), 15, 'calls are 15 minutes by default');
select is((select status from public.call_bookings where booking_id = 'LE-TEST-1'), 'scheduled', 'a booking starts scheduled');
select throws_ok(
  $$insert into public.call_bookings (booking_id, student_name, student_email, mentor_email, start_time) values ('LE-TEST-1', 'Asha', 'a@example.com', 'b@example.com', now())$$,
  '23505', null, 'the same Zoho booking is saved once'
);
select throws_ok(
  $$update public.call_bookings set meeting_url = 'javascript:alert(1)' where booking_id = 'LE-TEST-1'$$,
  '23514', null, 'meeting links are https'
);

-- The words: one Quick Call row per audience, with its own parts.
select is(
  (select count(*)::int from (
    select popup from public.popup_content_not_loggedin where popup = 'quick-call'
    union all select popup from public.popup_content_loggedin where popup = 'quick-call'
    union all select popup from public.popup_content_premium where popup = 'quick-call') rows),
  3, 'a quick-call words row per audience'
);
select throws_ok(
  $$update public.popup_content_premium set premium_title = null where popup = 'quick-call'$$,
  '23514', null, 'Quick Call titles and buttons always have words'
);

select * from finish();
rollback;
