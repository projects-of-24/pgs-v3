-- Scholarship call (approved preview, 16 Dec 2026): "Book Your Free Scholarship Call" on /scholarship opens the
-- Quick Call popup as a scholarship call. Same screens, same Zoho Bookings consultation and slots, same three
-- visitor types (not logged in, Standard, Premium).
--
-- 1. call_leads.lead_source: QUICK CALL or SCHOLARSHIP CALL (the Zoho CRM Lead_Source is the same word).
-- 2. call_bookings.call_from: which button the booked call came from, copied from its request. Bookings that came
--    with no PGS request (made straight on Zoho's page) stay QUICK CALL.
-- 3. The popup words: a 'scholarship-call' row in the three audience tables, with the Quick Call parts, edited at
--    /ops/popups/scholarship-call.

-- 1. ── call_leads ──────────────────────────────────────────────────────────
alter table public.call_leads
  add constraint call_leads_lead_source_check check (lead_source in ('QUICK CALL', 'SCHOLARSHIP CALL'));
create index call_leads_source_idx on public.call_leads (lead_source, created_at desc);

comment on table public.call_leads is
  'Quick Call and Scholarship Call requests (lead_source). Zoho CRM lead (Lead_Source = lead_source) and emails only once a slot is booked; booked = false means no slot was picked.';

-- 2. ── call_bookings ───────────────────────────────────────────────────────
alter table public.call_bookings
  add column call_from text not null default 'QUICK CALL' check (call_from in ('QUICK CALL', 'SCHOLARSHIP CALL'));
grant select (call_from) on public.call_bookings to authenticated;
create index call_bookings_from_idx on public.call_bookings (call_from, start_time desc);

comment on column public.call_bookings.call_from is
  'The button the call was booked from: QUICK CALL (Set Up a Quick Call) or SCHOLARSHIP CALL (Book Your Free Scholarship Call). Copied from call_leads.lead_source.';

-- 3. ── scholarship call words ──────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['popup_content_not_loggedin', 'popup_content_loggedin', 'popup_content_premium'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_popup_check');
    execute format('alter table public.%I add constraint %I check (popup in (
      ''join-team'', ''loan-check'', ''apply-pgs'', ''scholarship'', ''medical-finance'', ''financial-blueprint'',
      ''partnership'', ''rotation-enquiry'', ''rotation-documents'', ''quick-call'', ''scholarship-call''))', t, t || '_popup_check');

    -- The call popups' words rule now covers both rows.
    execute format('alter table public.%I drop constraint %I', t, t || '_quick_call_words');
    execute format('alter table public.%I add constraint %I check (popup not in (''quick-call'', ''scholarship-call'') or (
      coalesce(ready_title, '''') <> '''' and coalesce(ready_cta, '''') <> ''''
      and coalesce(premium_title, '''') <> '''' and coalesce(premium_cta, '''') <> ''''
      and coalesce(booked_title, '''') <> ''''
      and (not show_form_line or coalesce(form_line, '''') <> '''')
      and (not show_ready_chip or coalesce(ready_chip, '''') <> '''')
      and (not show_ready_text or coalesce(ready_text, '''') <> '''')
      and (not show_ready_later or coalesce(ready_later, '''') <> '''')
      and (not show_premium_chip or coalesce(premium_chip, '''') <> '''')
      and (not show_premium_text or coalesce(premium_text, '''') <> '''')
      and (not show_slots_line or coalesce(slots_line, '''') <> '''')
      and (not show_booked_chip or coalesce(booked_chip, '''') <> '''')
      and (not show_booked_text or coalesce(booked_text, '''') <> '''')
      and (not show_booked_small or coalesce(booked_small, '''') <> '''')
    ))', t, t || '_quick_call_words');

    -- A copy of the quick-call row; only the left side's words differ (Premium keeps its own left side).
    execute format('create temp table scholarship_call_row on commit drop as select * from public.%I where popup = ''quick-call''', t);
    update scholarship_call_row set popup = 'scholarship-call', updated_by = null, updated_at = now();
    if t <> 'popup_content_premium' then
      update scholarship_call_row set
        tag = 'scholarship call',
        tagline = 'Clear your scholarship doubts in one call with the PGS team.',
        note = E'find your\nscholarship\npath';
    end if;
    execute format('insert into public.%I select * from scholarship_call_row on conflict (popup) do nothing', t);
    drop table scholarship_call_row;
  end loop;
end;
$$;
