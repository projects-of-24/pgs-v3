import "server-only";
import { after, NextResponse } from "next/server";
import { emailDomainAcceptsMail } from "@/lib/email-domain";
import { readJsonObject } from "@/lib/http";
import { createZohoLead } from "@/lib/integrations/zoho-crm";
import { escapeHtml, sendResendEmail } from "@/lib/integrations/resend-mail";
import { loadHiddenChoices } from "@/lib/popup-text-server";
import { resolvePopupVisitor } from "@/lib/popup-visitor-server";
import { CONTACT_FIELDS } from "@/features/popups/popup-text";
import { loadPopupLabels } from "@/lib/popups-server";
import { consumeRateLimit, logServerError, type RateLimitScope } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { OptionListKey } from "@/features/popups/popup-registry";

/**
 * What every popup form does with a submission: check it, save the row, answer the visitor, then
 * create the Zoho lead and send the alert email. Each popup only says what is different (LEAD_FORMS).
 */

/** Owner decisions (2026-12-02): Zoho Company + notify inbox. Env can override. */
export const ZOHO_COMPANY = "orualthouse.studio";
export const DEFAULT_NOTIFY = "stack@projectsof24.com";
const THANKS = "Thank you. We will connect with you soon.";

type LeadRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  lead_source: string;
  zoho_lead_id: string | null;
  sync_status: "PENDING" | "SUCCESS" | "FAILED";
  sync_error: string | null;
  sync_attempts: number;
  email_status: "PENDING" | "SENT" | "FAILED";
  source_page: string | null;
  [column: string]: unknown;
};

const pickedSwitches = (lead: LeadRow) => (lead.aiming as string[]).join(", ") || "Nothing selected";

const LEAD_FORMS = {
  "join-team": {
    table: "join_team_leads",
    name: "Join the Team",
    rateLimit: "public.join-team" as RateLimitScope,
    notifyTo: () => process.env.JOIN_TEAM_NOTIFY_TO,
    /** Zoho fields besides name, email, phone, company and lead source. */
    zoho: (lead: LeadRow) => (lead.referral_interest == null ? {} : { referralInterest: String(lead.referral_interest) }),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Referral interest", answerOf(lead.referral_interest)]]
  },
  "loan-check": {
    table: "loan_leads",
    name: "Loan check",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.LOAN_CHECK_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    // Owner (2026-12-11): the aims and the country stay in our database, not in Zoho.
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [
      ["Aiming to sort out", pickedSwitches(lead)],
      ["Study country", answerOf(lead.country)]
    ]
  },
  // The student's answers stay in our database here too, as for the loan popup.
  "apply-pgs": {
    table: "apply_pgs_leads",
    name: "Apply with PGS",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.APPLY_PGS_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Planning to study", answerOf(lead.planning_to_study)]]
  },
  scholarship: {
    table: "scholarship_leads",
    name: "Scholarship",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.SCHOLARSHIP_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [
      ["Country aiming for", answerOf(lead.country)],
      ["Course level", answerOf(lead.course_level)]
    ]
  },
  "medical-finance": {
    table: "medical_finance_leads",
    name: "Medical finance",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.MEDICAL_FINANCE_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Describes them best", answerOf(lead.prep_stage)]]
  },
  "financial-blueprint": {
    table: "financial_leads",
    name: "Financial blueprint",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.FINANCIAL_BLUEPRINT_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Describes them best", answerOf(lead.study_stage)]]
  },
  partnership: {
    table: "partnership_leads",
    name: "Partnership",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.PARTNERSHIP_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Aiming to sort out", pickedSwitches(lead)]]
  },
  "rotation-enquiry": {
    table: "rotation_enquiry_leads",
    name: "Rotation enquiry",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.ROTATION_ENQUIRY_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Aiming to sort out", pickedSwitches(lead)], ["Describes them best", answerOf(lead.describes_best)]]
  },
  "rotation-documents": {
    table: "rotation_document_leads",
    name: "Rotation documents",
    rateLimit: "public.lead" as RateLimitScope,
    notifyTo: () => process.env.ROTATION_DOCUMENTS_NOTIFY_TO || process.env.JOIN_TEAM_NOTIFY_TO,
    zoho: () => ({}),
    emailRows: (lead: LeadRow): Array<[string, string]> => [["Describes them best", answerOf(lead.describes_best)]]
  }
};

/** A dropdown a Super Admin hid has no answer. */
function answerOf(value: unknown): string {
  return value == null ? "Not asked" : String(value);
}

export type LeadFormKey = keyof typeof LEAD_FORMS;

async function updateLead(form: LeadFormKey, id: string, values: Record<string, unknown>): Promise<LeadRow | null> {
  const { data, error } = await createSupabaseAdminClient().from(LEAD_FORMS[form].table).update(values).eq("id", id).select("*").maybeSingle();
  if (error) throw error;
  return data as LeadRow | null;
}

/** Create the lead in Zoho and store the result. Skips leads that already synced. */
async function syncLeadToZoho(form: LeadFormKey, lead: LeadRow): Promise<LeadRow> {
  if (lead.sync_status === "SUCCESS" && lead.zoho_lead_id) return lead;
  const config = LEAD_FORMS[form];
  const result = await createZohoLead({
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    leadSource: lead.lead_source,
    company: process.env.ZOHO_LEAD_COMPANY?.trim() || ZOHO_COMPANY,
    sourcePage: lead.source_page,
    form: config.name,
    ...config.zoho(lead)
  });
  if (!result.ok) logServerError("popup_lead_zoho_failed", new Error(result.error), { form, lead_id: lead.id });
  const sync_attempts = lead.sync_attempts + 1;
  return (await updateLead(form, lead.id, result.ok
    ? { zoho_lead_id: result.id, sync_status: "SUCCESS", sync_error: null, synced_at: new Date().toISOString(), sync_attempts }
    : { sync_status: "FAILED", sync_error: result.error, sync_attempts })) ?? lead;
}

export function leadAlertEmail(form: LeadFormKey, lead: LeadRow) {
  const config = LEAD_FORMS[form];
  const zohoLine =
    lead.sync_status === "SUCCESS"
      ? `Created in Zoho CRM (lead id ${lead.zoho_lead_id}).`
      : `Zoho sync FAILED: ${lead.sync_error ?? "unknown error"}. The lead is saved in PGS (Leads → ${config.name}).`;
  const rows: Array<[string, string]> = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Phone (WhatsApp)", lead.phone || "Not given"],
    ...config.emailRows(lead),
    ["Lead source", lead.lead_source]
  ];
  const text = ["New Lead", "", ...rows.map(([k, v]) => `${k}: ${v}`), "", zohoLine].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
<h2 style="margin:0 0 12px">New Lead</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="color:#555">${escapeHtml(k)}</td><td><strong>${escapeHtml(v)}</strong></td></tr>`)
    .join("")}</table>
<p style="margin-top:16px">${escapeHtml(zohoLine)}</p></div>`;
  return { subject: `New Lead: ${lead.name}`, text, html };
}

/** Email the team once per lead. */
async function sendLeadAlert(form: LeadFormKey, lead: LeadRow): Promise<void> {
  if (lead.email_status === "SENT") return;
  const config = LEAD_FORMS[form];
  const from = process.env.RESEND_FROM?.trim() || `PGS ${config.name} <${DEFAULT_NOTIFY}>`;
  const to = (config.notifyTo()?.trim() || DEFAULT_NOTIFY).split(",").map((v) => v.trim()).filter(Boolean);
  const result = await sendResendEmail({ from, to, ...leadAlertEmail(form, lead) });
  if (!result.ok) logServerError("popup_lead_email_failed", new Error(result.error), { form, lead_id: lead.id });
  await updateLead(form, lead.id, { email_status: result.ok ? "SENT" : "FAILED" });
}

/** Runs after the visitor already has their success response. Never throws. */
async function processLead(form: LeadFormKey, lead: LeadRow): Promise<void> {
  try {
    await sendLeadAlert(form, await syncLeadToZoho(form, lead));
  } catch (error) {
    logServerError("popup_lead_process_failed", error, { form, lead_id: lead.id });
  }
}

type Checked =
  | { ok: false; errors: Record<string, string | undefined> }
  | {
      ok: true;
      email: string;
      /** The table row to insert. */
      row: Record<string, unknown>;
      /** Choices that must still be in their list: the options are edited at /ops/popups. */
      /** A hidden dropdown's answer is null: nothing to check. */
      choices: Array<{ list: OptionListKey; picked: Array<string | null>; field: string; message: string }>;
    };

/**
 * `check` gets what is not asked: the dropdowns and switch groups a Super Admin hid (popup-text.ts), and for a
 * logged-in student also name, email and phone (taken from their account).
 */
export async function submitPopupLead(
  request: Request,
  form: LeadFormKey,
  check: (body: Record<string, unknown>, hidden: readonly string[]) => Checked
) {
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(request, 10_000);
  } catch {
    return NextResponse.json({ message: "Invalid submission." }, { status: 400 });
  }

  // Honeypot: real visitors never see or fill this field.
  if (typeof body.website === "string" && body.website.trim()) return NextResponse.json({ message: THANKS }, { status: 201 });

  const refuse = (errors: Record<string, string | undefined>, message = "Please check the highlighted fields.") =>
    NextResponse.json({ message, errors }, { status: 422 });

  // A logged-in student is not asked for name, email and phone: their account's are used, whatever the form sent.
  // Only what the account is missing comes from the form (the popup asked for it).
  const visitor = await resolvePopupVisitor();
  const loggedIn = visitor.audience !== "anonymous";
  if (loggedIn) body = { ...body, ...visitor.account };

  // The account's details are not checked like typed ones (no phone needed, the sign-in email is used as it is).
  const checked = check(body, [...(await loadHiddenChoices(form, visitor.audience)), ...(loggedIn ? CONTACT_FIELDS : [])]);
  if (!checked.ok) return refuse(checked.errors);

  const config = LEAD_FORMS[form];
  const limit = await consumeRateLimit(request, config.rateLimit, checked.email);
  if (!limit.allowed) {
    return NextResponse.json(
      { message: limit.configured ? "Please wait a few minutes before trying again." : "Submissions are temporarily unavailable." },
      { status: limit.configured ? 429 : 503 }
    );
  }

  // A typed address is checked; a logged-in student's sign-in address is theirs already.
  if (!loggedIn && !(await emailDomainAcceptsMail(checked.email))) {
    return refuse({ email: "This email domain doesn't exist. Check the spelling after @." });
  }

  let lead: LeadRow;
  try {
    for (const choice of checked.choices) {
      const current = await loadPopupLabels(choice.list);
      if (!choice.picked.every((label) => label === null || current.includes(label))) {
        return refuse({ [choice.field]: choice.message }, "That option has changed. Please choose again.");
      }
    }
    const { data, error } = await createSupabaseAdminClient().from(config.table).insert(checked.row).select("*").single();
    if (error || !data) throw error ?? new Error("Insert returned no row.");
    lead = data as LeadRow;
  } catch (error) {
    logServerError("popup_lead_insert_failed", error, { form });
    return NextResponse.json({ message: "We could not save your details. Please try again." }, { status: 503 });
  }

  // Zoho + email never block or fail the visitor's submission; the row is already saved.
  after(() => processLead(form, lead));

  return NextResponse.json({ message: THANKS, persisted: true }, { status: 201 });
}
