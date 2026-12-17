-- Schedule Now Call (owner, 17 Dec 2026): "Schedule Now" in the Meet + Greet card ("Got questions about
-- #purplePremium?") on the USMLE, PLAB, AMC and non-medical Premium pages opens the call popup as its own popup,
-- like Premium Journey Call (20261230120000). Same screens, same Zoho Bookings consultation, same three visitor types.
--
-- 1. call_leads.lead_source and call_bookings.call_from gain SCHEDULE NOW CALL (also the Zoho CRM Lead_Source).
-- 2. The popup words: a 'schedule-now-call' row in the three audience tables, edited at
--    /ops/popups/schedule-now-call.

-- 1. ── lead source ─────────────────────────────────────────────────────────
alter table public.call_leads drop constraint call_leads_lead_source_check;
alter table public.call_leads
  add constraint call_leads_lead_source_check
  check (lead_source in ('QUICK CALL', 'SCHOLARSHIP CALL', 'PREMIUM JOURNEY QUICK CALL', 'SCHEDULE NOW CALL'));

alter table public.call_bookings drop constraint call_bookings_call_from_check;
alter table public.call_bookings
  add constraint call_bookings_call_from_check
  check (call_from in ('QUICK CALL', 'SCHOLARSHIP CALL', 'PREMIUM JOURNEY QUICK CALL', 'SCHEDULE NOW CALL'));

comment on table public.call_leads is
  'Quick Call, Scholarship Call, Premium Journey Call and Schedule Now Call requests (lead_source). Zoho CRM lead (Lead_Source = lead_source) only once a slot is booked; booked = false means no slot was picked.';
comment on column public.call_bookings.call_from is
  'The button the call was booked from: QUICK CALL (Set Up a Quick Call), SCHOLARSHIP CALL (Book Your Free Scholarship Call), PREMIUM JOURNEY QUICK CALL (Start Your #purplePremium Journey) or SCHEDULE NOW CALL (Schedule Now in the Meet + Greet card). Copied from call_leads.lead_source.';

-- 2. ── schedule now call words ──────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['popup_content_not_loggedin', 'popup_content_loggedin', 'popup_content_premium'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_popup_check');
    execute format('alter table public.%I add constraint %I check (popup in (
      ''join-team'', ''loan-check'', ''apply-pgs'', ''scholarship'', ''medical-finance'', ''financial-blueprint'',
      ''partnership'', ''rotation-enquiry'', ''rotation-documents'', ''quick-call'', ''scholarship-call'',
      ''premium-journey-call'', ''schedule-now-call''))', t, t || '_popup_check');

    -- The call popups' words rule now covers all four rows.
    execute format('alter table public.%I drop constraint %I', t, t || '_quick_call_words');
    execute format('alter table public.%I add constraint %I check (popup not in (''quick-call'', ''scholarship-call'', ''premium-journey-call'', ''schedule-now-call'') or (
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
    execute format('create temp table schedule_now_call_row on commit drop as select * from public.%I where popup = ''quick-call''', t);
    update schedule_now_call_row set popup = 'schedule-now-call', updated_by = null, updated_at = now();
    if t <> 'popup_content_premium' then
      update schedule_now_call_row set
        tag = 'meet + greet',
        tagline = 'Book a 15-minute call with a PGS expert. Pick a slot that suits you.',
        note = E'meet an\nexpert';
    end if;
    execute format('insert into public.%I select * from schedule_now_call_row on conflict (popup) do nothing', t);
    drop table schedule_now_call_row;
  end loop;
end;
$$;
