import "server-only";
import { createZohoLead } from "@/lib/integrations/zoho-crm";
import { escapeHtml, sendResendEmail } from "@/lib/integrations/resend-mail";
import { logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Owner decisions (2026-12-02): Zoho Company + notify inbox. Env can override. */
const ZOHO_COMPANY = "orualthouse.studio";
const DEFAULT_NOTIFY = "stack@projectsof24.com";

type LeadRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  referral_interest: string;
  lead_source: string;
  zoho_lead_id: string | null;
  sync_status: "PENDING" | "SUCCESS" | "FAILED";
  sync_error: string | null;
  sync_attempts: number;
  email_status: "PENDING" | "SENT" | "FAILED";
  source_page: string | null;
  created_at: string;
};

const LEAD_COLUMNS =
  "id,name,email,phone,referral_interest,lead_source,zoho_lead_id,sync_status,sync_error,sync_attempts,email_status,source_page,created_at";

async function loadLead(id: string): Promise<LeadRow | null> {
  const client = createSupabaseAdminClient();
  const { data, error } = await client.from("website_leads").select(LEAD_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as LeadRow | null) ?? null;
}

/** Create the lead in Zoho and store the result. Skips leads that already synced. */
export async function syncLeadToZoho(id: string): Promise<LeadRow | null> {
  const client = createSupabaseAdminClient();
  const lead = await loadLead(id);
  if (!lead) return null;
  if (lead.sync_status === "SUCCESS" && lead.zoho_lead_id) return lead;

  const result = await createZohoLead({
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    referralInterest: lead.referral_interest,
    leadSource: lead.lead_source,
    company: process.env.ZOHO_LEAD_COMPANY?.trim() || ZOHO_COMPANY,
    sourcePage: lead.source_page
  });

  const update = result.ok
    ? { zoho_lead_id: result.id, sync_status: "SUCCESS", sync_error: null, synced_at: new Date().toISOString(), sync_attempts: lead.sync_attempts + 1 }
    : { sync_status: "FAILED", sync_error: result.error, sync_attempts: lead.sync_attempts + 1 };
  if (!result.ok) logServerError("join_team_zoho_failed", new Error(result.error), { lead_id: id });

  const { data, error } = await client.from("website_leads").update(update).eq("id", id).select(LEAD_COLUMNS).maybeSingle();
  if (error) throw error;
  return (data as LeadRow | null) ?? null;
}

function notifyEmail(lead: LeadRow) {
  const zohoLine =
    lead.sync_status === "SUCCESS"
      ? `Created in Zoho CRM (lead id ${lead.zoho_lead_id}).`
      : `Zoho sync FAILED: ${lead.sync_error ?? "unknown error"}. The lead is saved in PGS (Leads → Join the team).`;
  const rows: Array<[string, string]> = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Phone (WhatsApp)", lead.phone],
    ["Referral interest", lead.referral_interest],
    ["Lead source", lead.lead_source]
  ];
  const text = [`New Lead`, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", zohoLine].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
<h2 style="margin:0 0 12px">New Lead</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="color:#555">${escapeHtml(k)}</td><td><strong>${escapeHtml(v)}</strong></td></tr>`)
    .join("")}</table>
<p style="margin-top:16px">${escapeHtml(zohoLine)}</p></div>`;
  return { subject: `New Lead: ${lead.name}`, text, html };
}

/** Email the Super Admin once per lead. */
export async function sendLeadNotification(lead: LeadRow): Promise<void> {
  if (lead.email_status === "SENT") return;
  const from = process.env.RESEND_FROM?.trim() || `PGS Join the Team <${DEFAULT_NOTIFY}>`;
  const to = (process.env.JOIN_TEAM_NOTIFY_TO?.trim() || DEFAULT_NOTIFY).split(",").map((v) => v.trim()).filter(Boolean);
  const message = notifyEmail(lead);
  const result = await sendResendEmail({ from, to, ...message });
  if (!result.ok) logServerError("join_team_email_failed", new Error(result.error), { lead_id: lead.id });
  const client = createSupabaseAdminClient();
  const { error } = await client.from("website_leads").update({ email_status: result.ok ? "SENT" : "FAILED" }).eq("id", lead.id);
  if (error) logServerError("join_team_email_status_failed", error, { lead_id: lead.id });
}

/** Runs after the visitor already has their success response. Never throws. */
export async function processJoinTeamLead(id: string): Promise<void> {
  try {
    const lead = await syncLeadToZoho(id);
    if (lead) await sendLeadNotification(lead);
  } catch (error) {
    logServerError("join_team_process_failed", error, { lead_id: id });
  }
}
