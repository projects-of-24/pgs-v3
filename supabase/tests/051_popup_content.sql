begin;
select plan(17);

-- Three audiences: not logged in, logged in (Standard), Premium.
select is(
  (select array_agg(tablename::text order by tablename) from pg_tables where schemaname = 'public' and tablename like 'popup\_content\_%'),
  array['popup_content_loggedin', 'popup_content_not_loggedin', 'popup_content_premium'],
  'one words table per audience'
);
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and tablename like 'popup\_content\_%' and rowsecurity),
  3, 'row level security is on for every words table'
);
select ok(
  not exists (select 1 from pg_tables where schemaname = 'public' and tablename like 'popup\_content\_%'
    and has_table_privilege('anon', format('public.%I', tablename), 'select')),
  'visitors cannot read any words table'
);
select ok(
  not exists (select 1 from pg_tables where schemaname = 'public' and tablename like 'popup\_content\_%'
    and (has_table_privilege('authenticated', format('public.%I', tablename), 'insert')
      or has_table_privilege('authenticated', format('public.%I', tablename), 'delete'))),
  'nobody adds or removes rows'
);
select is((select count(*)::int from public.popup_content_not_loggedin), 11, 'one row per popup, Quick Call and Scholarship Call included (not logged in)');
select is((select count(*)::int from public.popup_content_loggedin), 11, 'one row per popup, Quick Call and Scholarship Call included (Standard)');
select is((select count(*)::int from public.popup_content_premium), 11, 'one row per popup, Quick Call and Scholarship Call included (Premium)');
select is(
  (select show_switch_question from public.popup_content_not_loggedin where popup = 'join-team'),
  false, 'a part a popup does not have stays hidden'
);
select is(
  (select switch_question from public.popup_content_not_loggedin where popup = 'loan-check'),
  'What are you aiming to sort out?', 'each popup has its own words'
);

select throws_ok(
  $$insert into public.popup_content_loggedin (popup, cta) values ('no-such-popup', 'x')$$,
  '23514', null, 'only the website popups have rows'
);
select throws_ok(
  $$update public.popup_content_loggedin set call_url = 'javascript:alert(1)' where popup = 'scholarship'$$,
  '23514', null, 'the link must be a site page or https'
);
select throws_ok(
  $$update public.popup_content_premium set show_title = true, title = null where popup = 'scholarship'$$,
  '23514', null, 'a shown part needs its words'
);
select throws_ok(
  $$update public.popup_content_premium set cta = null where popup = 'scholarship'$$,
  '23502', null, 'the send button always has words'
);
update public.popup_content_loggedin set show_call = false, call_text = null, call_link = null, call_url = null where popup = 'scholarship';
select is((select show_call from public.popup_content_loggedin where popup = 'scholarship'), false, 'a hidden part may be empty');

-- Each audience keeps its own words.
update public.popup_content_premium set tag = 'premium words' where popup = 'scholarship';
select isnt((select tag from public.popup_content_not_loggedin where popup = 'scholarship'), 'premium words', 'changing Premium leaves the others');

-- A row keeps its popup.
update public.popup_content_premium set popup = 'loan-check' where popup = 'scholarship';
select is((select tag from public.popup_content_premium where popup = 'scholarship'), 'premium words', 'the popup of a row never changes');

-- A signed-in user who is not a Super Admin sees and changes nothing.
create temporary table before_tag as select tag from public.popup_content_not_loggedin where popup = 'scholarship';
grant select on before_tag to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
update public.popup_content_not_loggedin set tag = 'hacked' where popup = 'scholarship';
reset role;
select is(
  (select tag from public.popup_content_not_loggedin where popup = 'scholarship'),
  (select tag from before_tag), 'non admins cannot change the words'
);

select * from finish();
rollback;
