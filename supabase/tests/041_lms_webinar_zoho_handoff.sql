begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

-- A: creator · M: approver
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  ('00000000-0000-0000-0000-000000000000','d0410000-0000-4000-8000-00000000000a','authenticated','authenticated','zoho-a@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now()),
  ('00000000-0000-0000-0000-000000000000','d0410000-0000-4000-8000-00000000000c','authenticated','authenticated','zoho-m@example.test','',now(),'{}','{"pgs_context":"staff"}',now(),now());
insert into public.staff_profiles(user_id, role, display_name, status) values
  ('d0410000-0000-4000-8000-00000000000a','mentor','Zoho creator','active'),
  ('d0410000-0000-4000-8000-00000000000c','mentor','Zoho approver','active');
insert into public.staff_role_assignments(staff_user_id, role_id, assigned_by)
select sp.user_id, r.id, sp.user_id from public.staff_profiles sp join public.staff_roles r on r.key = sp.role
where sp.user_id::text like 'd0410000-%';
insert into public.staff_nav_grants(user_id, nav_key) values
  ('d0410000-0000-4000-8000-00000000000a','lms-teach-webinars'),
  ('d0410000-0000-4000-8000-00000000000c','lms-admin-webinars');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
create temp table jobs (k text primary key, v bigint) on commit drop;
grant all on jobs to service_role;

-- The handoff state the pages see, read as the owner (private functions are not for page roles).
create function pg_temp.handoff(p_key text) returns jsonb language sql as $$
  select private.lms_webinar_json((select v from ids where k = p_key))
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0410000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into ids values ('w1', public.lms_teach_webinar_save(null, 'Zoho one', null, now() + interval '2 days', 60, 20, null));
insert into ids values ('w2', public.lms_teach_webinar_save(null, 'Zoho two', null, now() + interval '3 days', 60, 20, null));

-- Workers only: a creator cannot claim or answer jobs, nor retry.
select throws_ok($$select public.lms_webinar_handoff_claim(null, 10)$$, '42501', null, 'creator cannot claim handoff jobs');
select throws_ok($$select public.lms_webinar_handoff_done(1, 'sent', null, null)$$, '42501', null, 'creator cannot answer handoff jobs');
select throws_ok(format('select public.lms_admin_webinar_handoff_retry(%L)', (select v from ids where k = 'w1')), '42501', null, 'retry needs the admin Webinars menu');

reset role;
-- The "waiting for approval" email (20261227100000) is not what this test is about: treat it as sent.
update private.integration_outbox set status = 'sent', processed_at = now()
where event_type = 'lms_webinar.mail_submitted' and entity_id in (select v::text from ids);
select is(pg_temp.handoff('w1') -> 'handoff', 'null'::jsonb, 'nothing queued while it waits for approval');

set local role authenticated;
set local request.jwt.claims = '{"sub":"d0410000-0000-4000-8000-00000000000c","role":"authenticated"}';
select public.lms_admin_webinar_decide((select v from ids where k = 'w1'), true, null);
select public.lms_admin_webinar_decide((select v from ids where k = 'w2'), true, null);

reset role;
select is(pg_temp.handoff('w1') -> 'handoff' ->> 'status', 'pending', 'approval queues the Zoho create');
select is((pg_temp.handoff('w1') ->> 'on_zoho')::boolean, false, 'not on Zoho yet');
insert into jobs
select 'c1', id from private.integration_outbox where deduplication_key = 'lms_webinar.create:' || (select v from ids where k = 'w1')
union all
select 'c2', id from private.integration_outbox where deduplication_key = 'lms_webinar.create:' || (select v from ids where k = 'w2');
update private.integration_outbox set attempts = 5 where id = (select v from jobs where k = 'c2');

-- The worker (service role) claims and answers.
set local role service_role;
select is(jsonb_array_length(public.lms_webinar_handoff_claim((select v from ids where k = 'w1'), 10)), 1, 'worker claims the job for that webinar');
select is(jsonb_array_length(public.lms_webinar_handoff_claim((select v from ids where k = 'w1'), 10)), 0, 'a claimed job is locked');
select public.lms_webinar_handoff_done((select v from jobs where k = 'c1'), 'sent', null,
  '{"key":"567891679","join_link":"https://join","start_link":"https://start","embed_url":"https://embed"}');
-- A failure on the sixth try gives up.
select is(jsonb_array_length(public.lms_webinar_handoff_claim((select v from ids where k = 'w2'), 10)), 1, 'sixth try claimed');
select public.lms_webinar_handoff_done((select v from jobs where k = 'c2'), 'retry', 'HTTP 500', null);

reset role;
select is((select meeting_id from public.lms_webinars where id = (select v from ids where k = 'w1')), '567891679', 'the Zoho key is stored');
select is((pg_temp.handoff('w1') ->> 'on_zoho')::boolean, true, 'now on Zoho');
select ok(not (pg_temp.handoff('w1') ? 'host_url') and not (pg_temp.handoff('w1') ? 'join_url'), 'Zoho links never reach the pages');
select is(pg_temp.handoff('w2') -> 'handoff' ->> 'status', 'failed', 'gives up after six tries');

-- Admin Retry starts it again.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d0410000-0000-4000-8000-00000000000c","role":"authenticated"}';
select public.lms_admin_webinar_handoff_retry((select v from ids where k = 'w2'));
-- Cancelling an approved webinar queues the Zoho delete, once.
select public.lms_admin_webinar_cancel((select v from ids where k = 'w1'), 'Teacher is ill');

reset role;
select is(pg_temp.handoff('w2') -> 'handoff' ->> 'status', 'pending', 'retry puts it back in the queue');
select is(pg_temp.handoff('w1') -> 'handoff' ->> 'action', 'cancel', 'cancel queues the Zoho delete');
select is((select count(*)::integer from private.integration_outbox o where o.entity_id = (select v from ids where k = 'w1')::text
  and o.event_type in ('lms_webinar.create', 'lms_webinar.cancel')), 2, 'one create and one cancel job, no more');

select * from finish();
rollback;
