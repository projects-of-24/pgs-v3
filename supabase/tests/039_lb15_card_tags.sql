-- B5 Loopboard: tags on cards. Shared list managed by admins; up to 6 per card; students tag own cards only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(25);

-- S student · M assigned mentor · F fellow (edit grant) · V fellow (view grant) · A admin · X outsider · SA super admin · P parent
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('00000000-0000-0000-0000-000000000000','bf100000-0000-4000-8000-000000000001','authenticated','authenticated','lb15-s@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf200000-0000-4000-8000-000000000002','authenticated','authenticated','lb15-m@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf300000-0000-4000-8000-000000000003','authenticated','authenticated','lb15-f@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf310000-0000-4000-8000-000000000031','authenticated','authenticated','lb15-v@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf400000-0000-4000-8000-000000000004','authenticated','authenticated','lb15-a@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf800000-0000-4000-8000-000000000008','authenticated','authenticated','lb15-x@example.test','',now(),'{}','{"pgs_context":"student"}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf900000-0000-4000-8000-000000000009','authenticated','authenticated','lb15-sa@example.test','',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','bf700000-0000-4000-8000-000000000007','authenticated','authenticated','lb15-p@example.test','',now(),'{}','{"pgs_context":"guardian"}',now(),now());
insert into public.staff_profiles(user_id,role,display_name) values
('bf200000-0000-4000-8000-000000000002','mentor','Mira Mentor'),
('bf300000-0000-4000-8000-000000000003','mentor','Priya Fellow'),
('bf310000-0000-4000-8000-000000000031','mentor','Kiran Viewer'),
('bf400000-0000-4000-8000-000000000004','admin','Asha Admin'),
('bf900000-0000-4000-8000-000000000009','super_admin','Sana Super');
insert into public.staff_role_assignments(staff_user_id,role_id,assigned_by)
select sp.user_id,r.id,'bf900000-0000-4000-8000-000000000009'
from public.staff_profiles sp join public.staff_roles r on r.key=sp.role where sp.user_id::text like 'bf%';
insert into public.premium_entitlements(student_id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at) values
('bf100000-0000-4000-8000-000000000001','active','admin_grant','12_month',12,now(),now(),now()+interval '12 months');
insert into public.mentor_assignments(mentor_id,student_id,assigned_by) values
('bf200000-0000-4000-8000-000000000002','bf100000-0000-4000-8000-000000000001','bf900000-0000-4000-8000-000000000009');
insert into public.student_guardian_relationships(student_id,guardian_user_id,guardian_email,relationship_label,status,accepted_at) values
('bf100000-0000-4000-8000-000000000001','bf700000-0000-4000-8000-000000000007','lb15-p@example.test','Mother','active',now());
select private.ensure_default_board_columns('bf100000-0000-4000-8000-000000000001','bf900000-0000-4000-8000-000000000009');
insert into public.student_tasks(id,student_id,column_id,title,sort_order,status,created_by,updated_by)
select v.id::uuid,'bf100000-0000-4000-8000-000000000001',c.id,v.title,v.so,v.st,v.who::uuid,v.who::uuid
from public.student_board_columns c,
 (values ('bf600000-0000-4000-8000-000000000001','SOP writing',1000,'live','bf200000-0000-4000-8000-000000000002'),
         ('bf600000-0000-4000-8000-000000000002','Secret draft',2000,'draft','bf200000-0000-4000-8000-000000000002')) v(id,title,so,st,who)
where c.student_id='bf100000-0000-4000-8000-000000000001' and c.key='journey_map';
-- The tag list is shared: start from the 9 starting tags, all active, whatever local lab data holds.
update public.loopboard_tags set active = (name in ('Important','Urgent','Waiting on student','Waiting on university','Documents','Finance','Visa','Test prep','Needs a call'));
create temporary table ids as select name, id from public.loopboard_tags where active;
grant select on ids to authenticated;
create temporary table sug(id uuid);
grant select, insert on sug to authenticated;

set local role authenticated;
-- the student's own suggestion, made the normal way
set local request.jwt.claims = '{"sub":"bf100000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into sug select public.loopboard_suggest_card('My idea');
-- grants: super admin's own request is approved at once (D3)
set local request.jwt.claims = '{"sub":"bf900000-0000-4000-8000-000000000009","role":"authenticated"}';
select public.loopboard_request_access('bf100000-0000-4000-8000-000000000001','bf300000-0000-4000-8000-000000000003','edit',30,'Help with SOP');
select public.loopboard_request_access('bf100000-0000-4000-8000-000000000001','bf310000-0000-4000-8000-000000000031','view',30,'Look only');

-- the starting list
select ok((select count(*) from public.loopboard_tags where active) >= 9, 'starting tags are there and anyone signed in can read them');

-- mentor tags a card
set local request.jwt.claims = '{"sub":"bf200000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(cardinality(public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', array(select id from ids where name in ('Urgent','Documents')))), 2, 'mentor tags a card');
select lives_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000002', array(select id from ids where name='Visa'))$$, 'mentor tags a draft');
select throws_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', array(select id from ids order by name limit 7))$$, 'P0001', 'loopboard_too_many_card_tags', 'at most 6 tags per card');
select throws_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', array[gen_random_uuid()])$$, 'P0001', 'loopboard_tag_invalid', 'an unknown tag is refused');
select throws_ok($$insert into public.loopboard_task_tags(task_id,tag_id,student_id) values ('bf600000-0000-4000-8000-000000000001',(select id from ids where name='Visa'),'bf100000-0000-4000-8000-000000000001')$$, '42501', null, 'no direct writes to card tags');
select throws_ok($$select public.loopboard_save_tags('[{"name":"Mine","color":"pink"}]')$$, 'P0001', 'loopboard_tags_forbidden', 'a mentor cannot change the tag list');

-- fellows
set local request.jwt.claims = '{"sub":"bf300000-0000-4000-8000-000000000003","role":"authenticated"}';
select lives_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', array(select id from ids where name in ('Urgent','Documents','Needs a call')))$$, 'an edit fellow can tag');
set local request.jwt.claims = '{"sub":"bf310000-0000-4000-8000-000000000031","role":"authenticated"}';
select throws_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', '{}')$$, 'P0001', 'loopboard_tags_forbidden', 'a view-only fellow cannot');
select is((select count(*)::int from public.loopboard_task_tags where task_id='bf600000-0000-4000-8000-000000000001'), 3, 'a view-only fellow reads the tags');

-- student
set local request.jwt.claims = '{"sub":"bf100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_task_tags), 3, 'student reads tags on live cards, not on the draft');
select throws_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', '{}')$$, 'P0001', 'loopboard_tags_forbidden', 'student cannot change tags on the mentor''s card');
select throws_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000002', '{}')$$, 'P0001', 'loopboard_not_found', 'a draft is not found for the student');
select lives_ok($$select public.loopboard_set_card_tags((select id from sug), array(select id from ids where name='Finance'))$$, 'student tags their own suggestion');

-- outsider
set local request.jwt.claims = '{"sub":"bf800000-0000-4000-8000-000000000008","role":"authenticated"}';
select is((select count(*)::int from public.loopboard_task_tags), 0, 'an outsider reads no card tags');
select throws_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', '{}')$$, 'P0001', 'loopboard_not_found', 'an outsider gets not found');

-- admin manages the list
set local request.jwt.claims = '{"sub":"bf400000-0000-4000-8000-000000000004","role":"authenticated"}';
select throws_ok($$select public.loopboard_save_tags('[{"name":"urgent","color":"red"}]')$$, 'P0001', 'loopboard_tag_duplicate', 'names are unique, case ignored');
select throws_ok($$select public.loopboard_save_tags('[{"name":"Way too long a tag name here","color":"red"}]')$$, 'P0001', 'loopboard_tag_invalid', 'name up to 24 characters');
select throws_ok($$select public.loopboard_save_tags('[{"name":"Odd","color":"orange"}]')$$, 'P0001', 'loopboard_tag_invalid', 'colour must be from the list');
select throws_ok($$select public.loopboard_save_tags((select jsonb_agg(jsonb_build_object('name','T'||g,'color','pink')) from generate_series(1,10) g))$$, 'P0001', 'loopboard_too_many_tags', 'at most 16 active tags');
select lives_ok($$select public.loopboard_save_tags((select jsonb_agg(jsonb_build_object('id',id,'name',case when name='Needs a call' then 'Call needed' else name end,'color','black','active',name<>'Urgent')) from ids))$$, 'admin renames, recolours and archives');

-- archived tag stays on the card but cannot be added again
set local request.jwt.claims = '{"sub":"bf200000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$select public.loopboard_set_card_tags('bf600000-0000-4000-8000-000000000001', array(select id from ids where name in ('Urgent','Documents')))$$, 'an archived tag already on the card can stay');
select throws_ok($$select public.loopboard_set_card_tags((select id from sug), array(select id from ids where name in ('Finance','Urgent')))$$, 'P0001', 'loopboard_tag_invalid', 'an archived tag cannot be added');

-- parent
set local request.jwt.claims = '{"sub":"bf700000-0000-4000-8000-000000000007","role":"authenticated"}';
select is((select (public.guardian_student_board('bf100000-0000-4000-8000-000000000001') -> 'columns' -> 0 -> 'cards' -> 0 -> 'tags')::text),
  '[{"name": "Urgent", "color": "black"}, {"name": "Documents", "color": "black"}]', 'parent sees tag names on live cards, in list order');
select is((select (e ->> 'task_count')::int from jsonb_array_elements(public.guardian_student_summary('bf100000-0000-4000-8000-000000000001') -> 'progress_columns') e where e ->> 'title' = 'Journey Map'),
  1, 'parent summary counts live cards only (not the draft or the waiting suggestion)');
select * from finish();
rollback;
