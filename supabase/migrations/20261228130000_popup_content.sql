-- The words of every website popup, edited by a Super Admin at /ops/popups/<popup> (Figma master 21:1285).
-- WRITTEN BY src/features/popups/popup-text-migration.test.ts FROM popup-text.ts: change that file, not this one.
-- Three tables, one per audience (not logged in, logged in / Standard, Premium), one row per popup.
-- Every row has the same master parts; a popup leaves the parts it does not have empty and hidden.
-- Each part can be hidden (show_<part>); a shown part has its words. The send button is always shown.
-- All three start with the same Figma words; Premium shows the left side and only the send button on the form.
-- The website reads them on the server (service role);
-- only a Super Admin reads or changes them directly.

-- Who saved last, and when. The popup of a row never changes.
create or replace function private.popup_content_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.popup := old.popup;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke all on function private.popup_content_touch() from public, anon, authenticated;

-- Anonymous: Visitors who are not logged in. They type their name, email and phone.
create table public.popup_content_not_loggedin (
  popup text primary key check (popup in ('join-team', 'loan-check', 'apply-pgs', 'scholarship', 'medical-finance', 'financial-blueprint', 'partnership', 'rotation-enquiry', 'rotation-documents')),
  title varchar(4),
  tag varchar(26),
  tagline varchar(132),
  note varchar(59),
  switch_question varchar(45),
  question_1 varchar(45),
  question_2 varchar(45),
  cta varchar(24) not null,
  done_title varchar(23),
  done_line varchar(61),
  done_next varchar(300),
  call_text varchar(50),
  call_link varchar(34),
  call_url varchar(300) check (call_url ~ '^(/[^/\\[:space:]][^[:space:]]*|/|https://[^[:space:]]+)$'),
  show_title boolean not null default false,
  show_tag boolean not null default false,
  show_tagline boolean not null default false,
  show_note boolean not null default false,
  show_switch_question boolean not null default false,
  show_question_1 boolean not null default false,
  show_question_2 boolean not null default false,
  show_done_title boolean not null default false,
  show_done_line boolean not null default false,
  show_done_next boolean not null default false,
  show_call boolean not null default false,
  constraint popup_content_not_loggedin_shown_have_words check (
    (not show_title or (coalesce(title, '') <> ''))
    and (not show_tag or (coalesce(tag, '') <> ''))
    and (not show_tagline or (coalesce(tagline, '') <> ''))
    and (not show_note or (coalesce(note, '') <> ''))
    and (not show_switch_question or (coalesce(switch_question, '') <> ''))
    and (not show_question_1 or (coalesce(question_1, '') <> ''))
    and (not show_question_2 or (coalesce(question_2, '') <> ''))
    and (not show_done_title or (coalesce(done_title, '') <> ''))
    and (not show_done_line or (coalesce(done_line, '') <> ''))
    and (not show_done_next or (coalesce(done_next, '') <> ''))
    and (not show_call or (coalesce(call_text, '') <> '' and coalesce(call_link, '') <> '' and coalesce(call_url, '') <> ''))
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
comment on table public.popup_content_not_loggedin is 'Popup words for anonymous visitors, one row per popup. Edited at /ops/popups/<popup>?audience=anonymous.';
insert into public.popup_content_not_loggedin (
  popup, title, tag, tagline, note, switch_question, question_1, question_2, cta, done_title, done_line, done_next, call_text, call_link, call_url, show_title, show_tag, show_tagline, show_note, show_switch_question, show_question_1, show_question_2, show_done_title, show_done_line, show_done_next, show_call
) values
  ('join-team', '#PGS', 'Referral access', 'Lets do some projects', E'lets\nscale', null, 'What kind of referral you are interested in?', null, 'lets connect', E'Hi future\nteam member', 'we will connect with you soon', null, null, null, null, true, true, true, true, false, true, false, true, true, false, false),
  ('loan-check', '#PGS', 'loan check 101', E'Not sure if you’ll get a study abroad loan?\nCheck your eligibility', E'get the\nboost your\nPREP\ndeserves', 'What are you aiming to sort out?', 'What country you are planning to study?', null, 'check my eligibility', 'you’re in', 'lets get things moving.', E'Here’s what happens next:\n\n- We review your profile\n- Estimate your approval chances\n- Match you with suitable lenders\n\nA PGS advisor will contact you shortly', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, true, true, false, true, true, true, true),
  ('apply-pgs', '#PGS', 'Lets connect', E'Lost Between Courses, Deadlines, and Decisions? Kickstart your study journey\nwith us.', E'get the\nboost your\nPREP\ndeserves', null, 'What are you planning to study?', null, 'get call from #pgs', 'you’re in', 'lets get things moving.', 'We got your details, will connect soon. If you are in a hurry give us a call on **9566566298** or book an appointment below.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, true, true),
  ('scholarship', '#PGS', 'scholarships Await', E'Different scholarships have different criteria,\nfigure out which alls you can stand in.', E'lets get your\noptions\nready', null, 'Country aiming for', 'Course Level', 'share update', 'you’re in', 'lets get things moving.', E'We’ve sent the #PGS Scholarship Guide to your email.\n\nThis covers the basics you actually need.\n\nWe’ll send your study toolkit and important updates on WhatsApp {(If you shared your WhatsApp number).} No spam. Unsubscribe anytime.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, true, true, true, true, true),
  ('medical-finance', '#PGS', 'medical pathway finance', 'Prepping your medical journey? Figure out your expenses', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'get my expense checklist', 'you’re in', E'Your medical pathway expense\nchecklist is on its way.', null, 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, false, true),
  ('financial-blueprint', '#PGS', 'financial blueprint', 'Planning to study abroad? Know your real costs first.', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'get my expense checklist', 'you’re in', E'Your study abroad expense\nchecklist is on its way.', null, 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, false, true),
  ('partnership', '#PGS', 'partnerships', E'We work with institutions to create\ninternational exposure, structured programs, and real outcomes.', E'Build global\npathways for\nyour students.', 'What are you aiming to sort out?', null, null, 'Let’s build something', 'you’re in', 'lets get things moving.', E'Our partnerships team will review your details\n\nand reach out to you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, true, false, false, true, true, true, true),
  ('rotation-enquiry', '#PGS', 'for usmle rotation', 'Stuck between USMLE steps, rotations, and match strategy?', E'get the\nboost your\nPREP\ndeserves', 'What are you aiming to sort out?', 'What describes you best?', null, 'i need to join', 'you’re in', 'lets get things moving.', 'A **USCE** advisor will contact you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, true, true, false, true, true, true, true),
  ('rotation-documents', '#PGS', 'for usmle rotation', E'Get checklist you need\nto secure your US clinical rotations.', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'i need to join', 'you’re in', 'lets get things moving.', 'A **USCE** advisor will contact you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, true, true);
create trigger popup_content_not_loggedin_touch before update on public.popup_content_not_loggedin
  for each row execute function private.popup_content_touch();
alter table public.popup_content_not_loggedin enable row level security;
revoke all on public.popup_content_not_loggedin from public, anon, authenticated;
grant select, update on public.popup_content_not_loggedin to authenticated;
grant select on public.popup_content_not_loggedin to service_role;
create policy "super admins read popup content" on public.popup_content_not_loggedin
  for select to authenticated using (private.lms_is_super_admin());
create policy "super admins change popup content" on public.popup_content_not_loggedin
  for update to authenticated using (private.lms_is_super_admin()) with check (private.lms_is_super_admin());

-- Standard: Logged-in students. Name, email and phone come from their account, so they are not asked.
create table public.popup_content_loggedin (
  popup text primary key check (popup in ('join-team', 'loan-check', 'apply-pgs', 'scholarship', 'medical-finance', 'financial-blueprint', 'partnership', 'rotation-enquiry', 'rotation-documents')),
  title varchar(4),
  tag varchar(26),
  tagline varchar(132),
  note varchar(59),
  switch_question varchar(45),
  question_1 varchar(45),
  question_2 varchar(45),
  cta varchar(24) not null,
  done_title varchar(23),
  done_line varchar(61),
  done_next varchar(300),
  call_text varchar(50),
  call_link varchar(34),
  call_url varchar(300) check (call_url ~ '^(/[^/\\[:space:]][^[:space:]]*|/|https://[^[:space:]]+)$'),
  show_title boolean not null default false,
  show_tag boolean not null default false,
  show_tagline boolean not null default false,
  show_note boolean not null default false,
  show_switch_question boolean not null default false,
  show_question_1 boolean not null default false,
  show_question_2 boolean not null default false,
  show_done_title boolean not null default false,
  show_done_line boolean not null default false,
  show_done_next boolean not null default false,
  show_call boolean not null default false,
  constraint popup_content_loggedin_shown_have_words check (
    (not show_title or (coalesce(title, '') <> ''))
    and (not show_tag or (coalesce(tag, '') <> ''))
    and (not show_tagline or (coalesce(tagline, '') <> ''))
    and (not show_note or (coalesce(note, '') <> ''))
    and (not show_switch_question or (coalesce(switch_question, '') <> ''))
    and (not show_question_1 or (coalesce(question_1, '') <> ''))
    and (not show_question_2 or (coalesce(question_2, '') <> ''))
    and (not show_done_title or (coalesce(done_title, '') <> ''))
    and (not show_done_line or (coalesce(done_line, '') <> ''))
    and (not show_done_next or (coalesce(done_next, '') <> ''))
    and (not show_call or (coalesce(call_text, '') <> '' and coalesce(call_link, '') <> '' and coalesce(call_url, '') <> ''))
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
comment on table public.popup_content_loggedin is 'Popup words for standard visitors, one row per popup. Edited at /ops/popups/<popup>?audience=standard.';
insert into public.popup_content_loggedin (
  popup, title, tag, tagline, note, switch_question, question_1, question_2, cta, done_title, done_line, done_next, call_text, call_link, call_url, show_title, show_tag, show_tagline, show_note, show_switch_question, show_question_1, show_question_2, show_done_title, show_done_line, show_done_next, show_call
) values
  ('join-team', '#PGS', 'Referral access', 'Lets do some projects', E'lets\nscale', null, 'What kind of referral you are interested in?', null, 'lets connect', E'Hi future\nteam member', 'we will connect with you soon', null, null, null, null, true, true, true, true, false, true, false, true, true, false, false),
  ('loan-check', '#PGS', 'loan check 101', E'Not sure if you’ll get a study abroad loan?\nCheck your eligibility', E'get the\nboost your\nPREP\ndeserves', 'What are you aiming to sort out?', 'What country you are planning to study?', null, 'check my eligibility', 'you’re in', 'lets get things moving.', E'Here’s what happens next:\n\n- We review your profile\n- Estimate your approval chances\n- Match you with suitable lenders\n\nA PGS advisor will contact you shortly', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, true, true, false, true, true, true, true),
  ('apply-pgs', '#PGS', 'Lets connect', E'Lost Between Courses, Deadlines, and Decisions? Kickstart your study journey\nwith us.', E'get the\nboost your\nPREP\ndeserves', null, 'What are you planning to study?', null, 'get call from #pgs', 'you’re in', 'lets get things moving.', 'We got your details, will connect soon. If you are in a hurry give us a call on **9566566298** or book an appointment below.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, true, true),
  ('scholarship', '#PGS', 'scholarships Await', E'Different scholarships have different criteria,\nfigure out which alls you can stand in.', E'lets get your\noptions\nready', null, 'Country aiming for', 'Course Level', 'share update', 'you’re in', 'lets get things moving.', E'We’ve sent the #PGS Scholarship Guide to your email.\n\nThis covers the basics you actually need.\n\nWe’ll send your study toolkit and important updates on WhatsApp {(If you shared your WhatsApp number).} No spam. Unsubscribe anytime.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, true, true, true, true, true),
  ('medical-finance', '#PGS', 'medical pathway finance', 'Prepping your medical journey? Figure out your expenses', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'get my expense checklist', 'you’re in', E'Your medical pathway expense\nchecklist is on its way.', null, 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, false, true),
  ('financial-blueprint', '#PGS', 'financial blueprint', 'Planning to study abroad? Know your real costs first.', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'get my expense checklist', 'you’re in', E'Your study abroad expense\nchecklist is on its way.', null, 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, false, true),
  ('partnership', '#PGS', 'partnerships', E'We work with institutions to create\ninternational exposure, structured programs, and real outcomes.', E'Build global\npathways for\nyour students.', 'What are you aiming to sort out?', null, null, 'Let’s build something', 'you’re in', 'lets get things moving.', E'Our partnerships team will review your details\n\nand reach out to you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, true, false, false, true, true, true, true),
  ('rotation-enquiry', '#PGS', 'for usmle rotation', 'Stuck between USMLE steps, rotations, and match strategy?', E'get the\nboost your\nPREP\ndeserves', 'What are you aiming to sort out?', 'What describes you best?', null, 'i need to join', 'you’re in', 'lets get things moving.', 'A **USCE** advisor will contact you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, true, true, false, true, true, true, true),
  ('rotation-documents', '#PGS', 'for usmle rotation', E'Get checklist you need\nto secure your US clinical rotations.', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'i need to join', 'you’re in', 'lets get things moving.', 'A **USCE** advisor will contact you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, true, false, true, true, true, true);
create trigger popup_content_loggedin_touch before update on public.popup_content_loggedin
  for each row execute function private.popup_content_touch();
alter table public.popup_content_loggedin enable row level security;
revoke all on public.popup_content_loggedin from public, anon, authenticated;
grant select, update on public.popup_content_loggedin to authenticated;
grant select on public.popup_content_loggedin to service_role;
create policy "super admins read popup content" on public.popup_content_loggedin
  for select to authenticated using (private.lms_is_super_admin());
create policy "super admins change popup content" on public.popup_content_loggedin
  for update to authenticated using (private.lms_is_super_admin()) with check (private.lms_is_super_admin());

-- Premium: Logged-in Premium students. Name, email and phone come from their account, so they are not asked.
create table public.popup_content_premium (
  popup text primary key check (popup in ('join-team', 'loan-check', 'apply-pgs', 'scholarship', 'medical-finance', 'financial-blueprint', 'partnership', 'rotation-enquiry', 'rotation-documents')),
  title varchar(4),
  tag varchar(26),
  tagline varchar(132),
  note varchar(59),
  switch_question varchar(45),
  question_1 varchar(45),
  question_2 varchar(45),
  cta varchar(24) not null,
  done_title varchar(23),
  done_line varchar(61),
  done_next varchar(300),
  call_text varchar(50),
  call_link varchar(34),
  call_url varchar(300) check (call_url ~ '^(/[^/\\[:space:]][^[:space:]]*|/|https://[^[:space:]]+)$'),
  show_title boolean not null default false,
  show_tag boolean not null default false,
  show_tagline boolean not null default false,
  show_note boolean not null default false,
  show_switch_question boolean not null default false,
  show_question_1 boolean not null default false,
  show_question_2 boolean not null default false,
  show_done_title boolean not null default false,
  show_done_line boolean not null default false,
  show_done_next boolean not null default false,
  show_call boolean not null default false,
  constraint popup_content_premium_shown_have_words check (
    (not show_title or (coalesce(title, '') <> ''))
    and (not show_tag or (coalesce(tag, '') <> ''))
    and (not show_tagline or (coalesce(tagline, '') <> ''))
    and (not show_note or (coalesce(note, '') <> ''))
    and (not show_switch_question or (coalesce(switch_question, '') <> ''))
    and (not show_question_1 or (coalesce(question_1, '') <> ''))
    and (not show_question_2 or (coalesce(question_2, '') <> ''))
    and (not show_done_title or (coalesce(done_title, '') <> ''))
    and (not show_done_line or (coalesce(done_line, '') <> ''))
    and (not show_done_next or (coalesce(done_next, '') <> ''))
    and (not show_call or (coalesce(call_text, '') <> '' and coalesce(call_link, '') <> '' and coalesce(call_url, '') <> ''))
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
comment on table public.popup_content_premium is 'Popup words for premium visitors, one row per popup. Edited at /ops/popups/<popup>?audience=premium.';
insert into public.popup_content_premium (
  popup, title, tag, tagline, note, switch_question, question_1, question_2, cta, done_title, done_line, done_next, call_text, call_link, call_url, show_title, show_tag, show_tagline, show_note, show_switch_question, show_question_1, show_question_2, show_done_title, show_done_line, show_done_next, show_call
) values
  ('join-team', '#PGS', 'Referral access', 'Lets do some projects', E'lets\nscale', null, 'What kind of referral you are interested in?', null, 'lets connect', E'Hi future\nteam member', 'we will connect with you soon', null, null, null, null, true, true, true, true, false, false, false, false, false, false, false),
  ('loan-check', '#PGS', 'loan check 101', E'Not sure if you’ll get a study abroad loan?\nCheck your eligibility', E'get the\nboost your\nPREP\ndeserves', 'What are you aiming to sort out?', 'What country you are planning to study?', null, 'check my eligibility', 'you’re in', 'lets get things moving.', E'Here’s what happens next:\n\n- We review your profile\n- Estimate your approval chances\n- Match you with suitable lenders\n\nA PGS advisor will contact you shortly', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('apply-pgs', '#PGS', 'Lets connect', E'Lost Between Courses, Deadlines, and Decisions? Kickstart your study journey\nwith us.', E'get the\nboost your\nPREP\ndeserves', null, 'What are you planning to study?', null, 'get call from #pgs', 'you’re in', 'lets get things moving.', 'We got your details, will connect soon. If you are in a hurry give us a call on **9566566298** or book an appointment below.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('scholarship', '#PGS', 'scholarships Await', E'Different scholarships have different criteria,\nfigure out which alls you can stand in.', E'lets get your\noptions\nready', null, 'Country aiming for', 'Course Level', 'share update', 'you’re in', 'lets get things moving.', E'We’ve sent the #PGS Scholarship Guide to your email.\n\nThis covers the basics you actually need.\n\nWe’ll send your study toolkit and important updates on WhatsApp {(If you shared your WhatsApp number).} No spam. Unsubscribe anytime.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('medical-finance', '#PGS', 'medical pathway finance', 'Prepping your medical journey? Figure out your expenses', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'get my expense checklist', 'you’re in', E'Your medical pathway expense\nchecklist is on its way.', null, 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('financial-blueprint', '#PGS', 'financial blueprint', 'Planning to study abroad? Know your real costs first.', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'get my expense checklist', 'you’re in', E'Your study abroad expense\nchecklist is on its way.', null, 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('partnership', '#PGS', 'partnerships', E'We work with institutions to create\ninternational exposure, structured programs, and real outcomes.', E'Build global\npathways for\nyour students.', 'What are you aiming to sort out?', null, null, 'Let’s build something', 'you’re in', 'lets get things moving.', E'Our partnerships team will review your details\n\nand reach out to you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('rotation-enquiry', '#PGS', 'for usmle rotation', 'Stuck between USMLE steps, rotations, and match strategy?', E'get the\nboost your\nPREP\ndeserves', 'What are you aiming to sort out?', 'What describes you best?', null, 'i need to join', 'you’re in', 'lets get things moving.', 'A **USCE** advisor will contact you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false),
  ('rotation-documents', '#PGS', 'for usmle rotation', E'Get checklist you need\nto secure your US clinical rotations.', E'get the\nboost your\nPREP\ndeserves', null, 'What describes you best?', null, 'i need to join', 'you’re in', 'lets get things moving.', 'A **USCE** advisor will contact you shortly.', 'Need to sort out the study journey?', 'Book a free 15min clarity call', '/quick-call', true, true, true, true, false, false, false, false, false, false, false);
create trigger popup_content_premium_touch before update on public.popup_content_premium
  for each row execute function private.popup_content_touch();
alter table public.popup_content_premium enable row level security;
revoke all on public.popup_content_premium from public, anon, authenticated;
grant select, update on public.popup_content_premium to authenticated;
grant select on public.popup_content_premium to service_role;
create policy "super admins read popup content" on public.popup_content_premium
  for select to authenticated using (private.lms_is_super_admin());
create policy "super admins change popup content" on public.popup_content_premium
  for update to authenticated using (private.lms_is_super_admin()) with check (private.lms_is_super_admin());

-- A hidden dropdown is not asked, so a lead can come without its answer.
alter table public.join_team_leads alter column referral_interest drop not null;
alter table public.loan_leads alter column country drop not null;
alter table public.apply_pgs_leads alter column planning_to_study drop not null;
alter table public.scholarship_leads alter column country drop not null;
alter table public.scholarship_leads alter column course_level drop not null;
alter table public.medical_finance_leads alter column prep_stage drop not null;
alter table public.financial_leads alter column study_stage drop not null;
alter table public.rotation_enquiry_leads alter column describes_best drop not null;
alter table public.rotation_document_leads alter column describes_best drop not null;
-- A logged-in student is not asked for a phone; an account without one sends a Join the team lead without it.
alter table public.join_team_leads alter column phone drop not null;
