-- Public forms reach the lead tables only through the site's server.
--
-- enquiries, lead_submissions, study_journey_enquiries and deadline_subscriptions accepted inserts
-- from anyone holding the public key, skipping the server's rate limits, size limit and checks.
-- The four form routes now write with the service role, as website_leads already does.
--
-- Deploy the code first: the old code inserts as anon and stops working once this is applied.

drop policy if exists "public submits enquiries" on public.enquiries;
drop policy if exists "public submits leads" on public.lead_submissions;
drop policy if exists "public submits study journeys" on public.study_journey_enquiries;
drop policy if exists "public subscribes to deadlines" on public.deadline_subscriptions;

revoke insert on public.enquiries, public.lead_submissions,
  public.study_journey_enquiries, public.deadline_subscriptions from anon, authenticated;
revoke usage, select on sequence public.enquiries_id_seq, public.lead_submissions_id_seq,
  public.study_journey_enquiries_id_seq, public.deadline_subscriptions_id_seq from anon, authenticated;

grant insert on public.enquiries, public.lead_submissions,
  public.study_journey_enquiries, public.deadline_subscriptions to service_role;
grant usage, select on sequence public.enquiries_id_seq, public.lead_submissions_id_seq,
  public.study_journey_enquiries_id_seq, public.deadline_subscriptions_id_seq to service_role;
