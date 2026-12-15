import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { emailDomainAcceptsMail } from "@/lib/email-domain";
import { readJsonObject, validUuid } from "@/lib/http";
import { fetchAppointments, getAppointment, isZohoBookingsConfigured } from "@/lib/integrations/zoho-bookings";
import { createZohoLead } from "@/lib/integrations/zoho-crm";
import { escapeHtml, sendResendEmail } from "@/lib/integrations/resend-mail";
import { DEFAULT_NOTIFY, ZOHO_COMPANY } from "@/lib/popup-leads-server";
import { resolvePopupVisitor } from "@/lib/popup-visitor-server";
import { callTimeLabel, parseBookingWebhook, type ParsedBooking } from "@/lib/quick-call-webhook";
import { consumeRateLimit, logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateQuickCall, type QuickCallStatus } from "@/features/quick-call/quick-call-fields";

/**
 * Quick Call (approved design, 15 Dec 2026).
 * 1. POST /api/quick-call: saves a call_leads row (Anonymous: the form; Standard: the profile) and answers with
 *    the Zoho Bookings link, with name, email, phone and pgs_ref (the row's id) filled in. Premium: refused.
 * 2. POST /api/webhooks/zoho-bookings: Zoho's workflow says a call was booked, moved or cancelled. The booking is
 *    saved in call_bookings (once per booking_id). Only then is the Zoho CRM lead made (Lead_Source QUICK CALL)
 *    and are the emails sent (Super Admin + student). No booking: no CRM lead and no email.
 * 3. GET /api/quick-call/status?ref=: the popup asks until the booking has arrived. With no webhook (localhost, or
 *    the workflow not set up) PGS asks the Zoho Bookings API for that person's booking itself, at most every 6s.
 * 4. Booking Calls → "Sync from Zoho": brings every booking of the last 30 / next 90 days up to date. It sends no
 *    email (they would be late) and makes a CRM lead only for a booking that came through a PGS request.
 */

const LEAD_SOURCE = "QUICK CALL";
const NOT_AVAILABLE = "Booking a call is not available right now. Please try again later.";

/** The booking page's own field names, filled in from the link (Zoho Bookings → booking form). */
const PREFILL = { name: "Name", email: "Email", phone: "Contact Number", ref: "pgs_ref" } as const;

type CallLead = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  audience: "anonymous" | "standard";
  student_id: string | null;
  source_page: string | null;
  lead_source: string;
  zoho_lead_id: string | null;
  sync_status: "PENDING" | "SUCCESS" | "FAILED";
  sync_attempts: number;
  booked: boolean;
};

type CallBooking = {
  id: string;
  booking_id: string;
  status: string;
  start_time: string;
  end_time: string | null;
  timezone: string | null;
  meeting_url: string | null;
  host_start_url: string | null;
  lead_id: string | null;
  student_name: string;
  student_email: string;
  zoho_lead_id: string | null;
};

/** The Super Admin's quick call page in Zoho Bookings (server env). Only Zoho Bookings pages are used. */
export function quickCallPageUrl(): URL | null {
  const value = process.env.ZOHO_BOOKINGS_QUICK_CALL_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)zohobookings\.(in|com|eu|com\.au|jp|ca|sa|uk)$/.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/**
 * The page with the details filled in. Zoho's embeddable page (…/portal-embed#/<id>) routes after the #, so the
 * details go there; a plain page link gets them as a normal query.
 */
export function bookingUrlFor(lead: Pick<CallLead, "id" | "name" | "email" | "phone">): string | null {
  const url = quickCallPageUrl();
  if (!url) return null;
  const params = new URLSearchParams();
  params.set(PREFILL.name, lead.name);
  params.set(PREFILL.email, lead.email);
  if (lead.phone) params.set(PREFILL.phone, lead.phone);
  params.set(PREFILL.ref, lead.id);
  if (url.hash.length > 1) {
    url.hash = `${url.hash.slice(1)}${url.hash.includes("?") ? "&" : "?"}${params.toString()}`;
  } else {
    for (const [key, value] of params) url.searchParams.set(key, value);
  }
  return url.toString();
}

// ── 1. The request ────────────────────────────────────────────────────────

/** A Standard student's open request of the last day is used again, so pressing the button twice is one lead. */
async function openStudentLead(studentId: string): Promise<CallLead | null> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await createSupabaseAdminClient()
    .from("call_leads")
    .select("*")
    .eq("student_id", studentId)
    .eq("booked", false)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as CallLead | null;
}

function sourcePageOf(value: unknown): string {
  return (typeof value === "string" ? value : "").slice(0, 120).replace(/[^\w\-/.?=&#%]/g, "") || "unknown";
}

export async function startQuickCall(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(request, 10_000);
  } catch {
    return NextResponse.json({ message: "Invalid request." }, { status: 400 });
  }
  // Honeypot: real visitors never fill it. No lead, no link.
  if (typeof body.website === "string" && body.website.trim()) return NextResponse.json({ message: NOT_AVAILABLE }, { status: 503 });

  const visitor = await resolvePopupVisitor();
  if (visitor.audience === "premium") {
    return NextResponse.json({ premium: true, message: "You’re already in Premium. For any doubts, please contact your admin." }, { status: 409 });
  }
  if (!quickCallPageUrl()) {
    logServerError("quick_call_not_configured", new Error("ZOHO_BOOKINGS_QUICK_CALL_URL is missing or not a Zoho Bookings page."));
    return NextResponse.json({ message: NOT_AVAILABLE }, { status: 503 });
  }

  const sourcePage = sourcePageOf(body.sourcePage);
  let row: Omit<CallLead, "id" | "zoho_lead_id" | "sync_status" | "sync_attempts" | "booked" | "lead_source">;
  if (visitor.audience === "standard" && visitor.userId) {
    // A logged-in student is never asked: the account's details are used, whatever the form sent.
    const { name = "PGS Student", email = "", phone = "" } = visitor.account;
    if (!email) return NextResponse.json({ message: "Your account has no email address. Please contact your admin." }, { status: 422 });
    row = { name, email, phone: phone || null, audience: "standard", student_id: visitor.userId, source_page: sourcePage };
  } else {
    const checked = validateQuickCall(body);
    if (!checked.ok) return NextResponse.json({ message: "Please check the highlighted fields.", errors: checked.errors }, { status: 422 });
    const { name, email, phone } = checked.value;
    row = { name, email, phone, audience: "anonymous", student_id: null, source_page: sourcePage };
  }

  const limit = await consumeRateLimit(request, "public.lead", row.email);
  if (!limit.allowed) {
    return NextResponse.json(
      { message: limit.configured ? "Please wait a few minutes before trying again." : "Submissions are temporarily unavailable." },
      { status: limit.configured ? 429 : 503 }
    );
  }
  if (row.audience === "anonymous" && !(await emailDomainAcceptsMail(row.email))) {
    return NextResponse.json({ message: "Please check the highlighted fields.", errors: { email: "This email domain doesn't exist. Check the spelling after @." } }, { status: 422 });
  }

  // One call each: someone with a call still to come is not given the calendar again.
  try {
    const active = await activeBookingFor({ studentId: row.student_id, email: row.email });
    if (active) {
      // A logged-in student sees their own call's time; a typed email only learns that it has a call.
      return NextResponse.json(
        row.student_id
          ? { alreadyBooked: bookedStatus(active) }
          : { alreadyBooked: { booked: true }, message: "This email already has a quick call booked. The time and join link are in that email." },
        { status: 409, headers: { "cache-control": "private, no-store" } }
      );
    }
  } catch (error) {
    logServerError("quick_call_active_read_failed", error);
    return NextResponse.json({ message: "We could not check your bookings. Please try again." }, { status: 503 });
  }

  let lead: CallLead;
  try {
    const open = row.student_id ? await openStudentLead(row.student_id) : null;
    if (open) {
      lead = open;
    } else {
      const { data, error } = await createSupabaseAdminClient().from("call_leads").insert({ ...row, lead_source: LEAD_SOURCE }).select("*").single();
      if (error || !data) throw error ?? new Error("Insert returned no row.");
      lead = data as CallLead;
    }
  } catch (error) {
    logServerError("quick_call_lead_insert_failed", error);
    return NextResponse.json({ message: "We could not save your details. Please try again." }, { status: 503 });
  }

  return NextResponse.json({ ok: true, ref: lead.id, bookingUrl: bookingUrlFor(lead) }, { status: 201, headers: { "cache-control": "private, no-store" } });
}

// ── One call each ─────────────────────────────────────────────────────────

/** A call still to come (not cancelled, not long over) for this student or email. Owner (2026-12-15): one call each. */
export async function activeBookingFor(who: { studentId?: string | null; email: string }): Promise<CallBooking | null> {
  const since = new Date(Date.now() - 60 * 60_000).toISOString();
  const admin = createSupabaseAdminClient();
  // Two plain filters rather than one or(): the email comes from Zoho and is never put into a filter string.
  const find = async (column: "student_id" | "student_email", value: string) => {
    const { data, error } = await admin
      .from("call_bookings")
      .select("*")
      .in("status", ["scheduled", "rescheduled"])
      .gte("start_time", since)
      .eq(column, value)
      .order("start_time", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data as CallBooking | null;
  };
  return (who.studentId ? await find("student_id", who.studentId) : null) ?? (await find("student_email", who.email.toLowerCase()));
}

function bookedStatus(booking: CallBooking): Extract<QuickCallStatus, { booked: true }> {
  return { booked: true, status: booking.status, startTime: booking.start_time, endTime: booking.end_time, timezone: booking.timezone };
}

/** For the words API: a logged-in student who already has a call opens on "You're booked!". */
export async function studentBooking(studentId: string, email: string): Promise<QuickCallStatus | null> {
  try {
    const booking = await activeBookingFor({ studentId, email });
    return booking ? bookedStatus(booking) : null;
  } catch (error) {
    logServerError("quick_call_active_read_failed", error);
    return null;
  }
}

// ── 3. The popup asks whether the booking has arrived ─────────────────────

export async function quickCallStatus(ref: string | null): Promise<QuickCallStatus | null> {
  if (!validUuid(ref)) return null;
  let status = await savedStatus(ref);
  if (!status.booked && (await pullBookingFor(ref))) status = await savedStatus(ref);
  return status;
}

async function savedStatus(ref: string): Promise<QuickCallStatus> {
  const { data, error } = await createSupabaseAdminClient()
    .from("call_bookings")
    .select("status,start_time,end_time,timezone")
    .eq("lead_id", ref)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { booked: false };
  return { booked: true, status: data.status, startTime: data.start_time, endTime: data.end_time, timezone: data.timezone };
}

/** The quick call's service id, from the booking page link (…/portal-embed#/410117000000541126). */
function quickCallServiceId(): string | undefined {
  const url = quickCallPageUrl();
  return /\d{10,}/.exec(`${url?.hash ?? ""}${url?.pathname ?? ""}`)?.[0];
}

const PULL_EVERY_MS = 6_000;
const lastPull = new Map<string, number>();

/** Asks Zoho Bookings for this request's booking. True when a booking was saved. Never throws. */
async function pullBookingFor(ref: string): Promise<boolean> {
  if (!isZohoBookingsConfigured()) return false;
  const now = Date.now();
  if ((lastPull.get(ref) ?? 0) > now - PULL_EVERY_MS) return false;
  if (lastPull.size > 500) lastPull.clear();
  lastPull.set(ref, now);
  try {
    const admin = createSupabaseAdminClient();
    const { data: lead, error } = await admin.from("call_leads").select("id,email,created_at").eq("id", ref).maybeSingle();
    if (error) throw error;
    // Only a request of the last two days is looked up: the popup is open while the person books.
    if (!lead || new Date(lead.created_at).getTime() < now - 2 * 24 * 60 * 60_000) return false;
    const rows = await fetchAppointments(new Date(now - 24 * 60 * 60_000), new Date(now + 60 * 24 * 60 * 60_000), {
      serviceId: quickCallServiceId(),
      customerEmail: lead.email
    });
    const ids = await unsavedIds(rows.map((row) => String(row.booking_id ?? "").replace(/^#/, "")).filter(Boolean).slice(0, 10));
    const found: Array<{ booking: ParsedBooking; raw: Record<string, unknown> }> = [];
    for (const id of ids) {
      const raw = await getAppointment(id);
      const parsed = parseBookingWebhook(raw);
      if (!parsed.ok) continue;
      const booking = parsed.booking;
      // This request's booking: Zoho sent back our reference, or (no reference) it was booked after the request.
      const ours = booking.ref ? booking.ref === lead.id : !booking.bookedOn || booking.bookedOn >= lead.created_at;
      if (ours) found.push({ booking, raw });
    }
    found.sort(byBookedOn);
    for (const { booking, raw } of found) await saveBooking(booking, raw, "notify");
    return found.length > 0;
  } catch (error) {
    logServerError("quick_call_pull_failed", error, { lead_id: ref });
    return false;
  }
}

/** The ids not yet in call_bookings. */
async function unsavedIds(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const { data, error } = await createSupabaseAdminClient().from("call_bookings").select("booking_id").in("booking_id", ids);
  if (error) throw error;
  const saved = new Set((data ?? []).map((row) => row.booking_id as string));
  return ids.filter((id) => !saved.has(id));
}

function byBookedOn(a: { booking: ParsedBooking }, b: { booking: ParsedBooking }): number {
  return (a.booking.bookedOn ?? a.booking.startTime).localeCompare(b.booking.bookedOn ?? b.booking.startTime);
}

export type SyncResult = { seen: number; created: number; updated: number; unchanged: number; failed: number };

/** A booked call counts as new for emails when Zoho says it was booked in the last 2 hours. */
const FRESH_MS = 2 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Brings call_bookings up to date from Zoho Bookings. Only bookings that are new, moved or cancelled are read in
 * full (join link, pgs_ref) and saved.
 * - "quiet" (Booking Calls → Sync from Zoho, last 30 / next 90 days): no email; a CRM lead only for PGS requests.
 * - "notify" (the automatic poll, /api/cron/zoho-bookings): the same emails as the webhook, so a call moved or
 *   cancelled from Zoho's email link is handled without a webhook. A new booking older than 2 hours is saved
 *   quietly: its emails would be late.
 */
export async function syncBookingsFromZoho(mode: "quiet" | "notify" = "quiet"): Promise<SyncResult | null> {
  if (!isZohoBookingsConfigured()) return null;
  const now = Date.now();
  const from = new Date(now - (mode === "quiet" ? 30 : 1) * DAY_MS);
  const rows = await fetchAppointments(from, new Date(now + 90 * DAY_MS), { serviceId: quickCallServiceId() });
  const listed = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const id = String(row.booking_id ?? "").replace(/^#/, "");
    if (id && listed.size < 300) listed.set(id, row);
  }
  const result: SyncResult = { seen: listed.size, created: 0, updated: 0, unchanged: 0, failed: 0 };
  if (!listed.size) return result;

  const { data: savedRows, error } = await createSupabaseAdminClient()
    .from("call_bookings")
    .select("booking_id,status,start_time")
    .in("booking_id", [...listed.keys()]);
  if (error) throw error;
  const saved = new Map((savedRows ?? []).map((row) => [row.booking_id as string, row as { status: string; start_time: string }]));

  // The short list has the status and time: a booking that has not changed is not read again.
  const toRead = [...listed.entries()].flatMap(([id, row]) => {
    const before = saved.get(id);
    const short = parseBookingWebhook(row);
    if (before && short.ok && sameBooking(before, short.booking)) {
      result.unchanged += 1;
      return [];
    }
    return [id];
  });

  const found: Array<{ booking: ParsedBooking; raw: Record<string, unknown> }> = [];
  for (let index = 0; index < toRead.length; index += 5) {
    const batch = await Promise.allSettled(toRead.slice(index, index + 5).map(async (id) => {
      const raw = await getAppointment(id);
      const parsed = parseBookingWebhook(raw);
      if (!parsed.ok) throw new Error(`${id}: ${parsed.error}`);
      return { booking: parsed.booking, raw };
    }));
    for (const item of batch) {
      if (item.status === "fulfilled") found.push(item.value);
      else {
        result.failed += 1;
        logServerError("quick_call_sync_read_failed", item.reason);
      }
    }
  }
  found.sort(byBookedOn);
  for (const { booking, raw } of found) {
    try {
      const isNew = !saved.has(booking.bookingId);
      const fresh = !booking.bookedOn || new Date(booking.bookedOn).getTime() > now - FRESH_MS;
      const how = mode === "notify" && (!isNew || fresh) ? "notify" : "quiet";
      const outcome = await saveBooking(booking, raw, how);
      if (outcome === "created") result.created += 1;
      else if (outcome === "updated") result.updated += 1;
    } catch (error) {
      result.failed += 1;
      logServerError("quick_call_sync_save_failed", error, { booking: booking.bookingId });
    }
  }
  return result;
}

/** Same time, and a status that means the same (Zoho has no "rescheduled": a moved call is "upcoming" again). */
function sameBooking(before: { status: string; start_time: string }, now: ParsedBooking): boolean {
  if (new Date(before.start_time).getTime() !== new Date(now.startTime).getTime()) return false;
  if (now.status === before.status) return true;
  return now.status === "scheduled" && before.status === "rescheduled";
}

// ── 2. Zoho Bookings tells us ─────────────────────────────────────────────

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** The workflow sends the shared secret in the x-pgs-webhook-secret header. */
export function webhookSecretMatches(request: Request): boolean {
  const secret = process.env.ZOHO_BOOKINGS_WEBHOOK_SECRET?.trim();
  if (!secret || secret.length < 24) return false;
  const sent = request.headers.get("x-pgs-webhook-secret")?.trim() ?? "";
  return timingSafeEqual(digest(sent), digest(secret));
}

async function leadFor(booking: ParsedBooking): Promise<CallLead | null> {
  const admin = createSupabaseAdminClient();
  if (booking.ref) {
    const { data, error } = await admin.from("call_leads").select("*").eq("id", booking.ref).maybeSingle();
    if (error) throw error;
    if (data) return data as CallLead;
  }
  // No reference came back: the latest open request with the same email in the last week.
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("call_leads")
    .select("*")
    .eq("email", booking.studentEmail)
    .eq("booked", false)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as CallLead | null;
}

/** The student's one active mentor, saved on the booking for later (no mentor email or menu yet). */
async function mentorOf(studentId: string | null): Promise<string | null> {
  if (!studentId) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from("mentor_assignments")
    .select("mentor_id")
    .eq("student_id", studentId)
    .eq("status", "active")
    .maybeSingle();
  if (error) {
    logServerError("quick_call_mentor_read_failed", error);
    return null;
  }
  return data?.mentor_id ?? null;
}

/** The Super Admin's own email (QUICK_CALL_NOTIFY_TO, else the Super Admin accounts, else the team inbox). */
async function superAdminEmails(): Promise<string[]> {
  const configured = process.env.QUICK_CALL_NOTIFY_TO?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
  if (configured.length) return configured;
  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.from("staff_profiles").select("user_id").eq("role", "super_admin").eq("status", "active").limit(5);
    if (error) throw error;
    const users = await Promise.all((data ?? []).map(({ user_id }) => admin.auth.admin.getUserById(user_id)));
    const emails = users.map(({ data: found }) => found.user?.email?.trim()).filter((email): email is string => Boolean(email));
    if (emails.length) return emails;
  } catch (error) {
    logServerError("quick_call_super_admin_read_failed", error);
  }
  return [DEFAULT_NOTIFY];
}

type WebhookOutcome = { status: number; body: Record<string, unknown> };

export async function receiveBookingWebhook(request: Request): Promise<WebhookOutcome> {
  if (!webhookSecretMatches(request)) return { status: 401, body: { ok: false } };
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(request, 100_000);
  } catch {
    return { status: 400, body: { ok: false, error: "Invalid JSON." } };
  }
  const parsed = parseBookingWebhook(body);
  if (!parsed.ok) {
    logServerError("quick_call_webhook_unreadable", new Error(parsed.error));
    return { status: 422, body: { ok: false, error: parsed.error } };
  }
  const saved = await saveBooking(parsed.booking, body, "notify");
  return saved === "created" ? { status: 201, body: { ok: true, saved } } : { status: 200, body: { ok: true, saved } };
}

/**
 * Saves a booking from the webhook, the popup's pull or the Sync button (once per booking_id).
 * "notify": a new booking gets its CRM lead and emails, a moved or cancelled one its emails.
 * "quiet" (Sync): no email; a new booking that came through a PGS request still gets its CRM lead.
 */
async function saveBooking(booking: ParsedBooking, raw: Record<string, unknown>, mode: "notify" | "quiet"): Promise<"created" | "updated" | "already"> {
  const admin = createSupabaseAdminClient();

  const { data: existing, error: readError } = await admin.from("call_bookings").select("*").eq("booking_id", booking.bookingId).maybeSingle();
  if (readError) throw readError;

  const changes = {
    consultation_name: booking.consultationName,
    student_phone: booking.studentPhone,
    start_time: booking.startTime,
    end_time: booking.endTime,
    duration_minutes: booking.durationMinutes ?? 15,
    timezone: booking.timezone,
    ...(booking.meetingUrl ? { meeting_provider: booking.meetingProvider, meeting_url: booking.meetingUrl } : {}),
    ...(booking.hostStartUrl ? { host_start_url: booking.hostStartUrl } : {}),
    custom_answers: booking.customAnswers,
    raw_payload: raw
  };

  if (existing) {
    const before = existing as CallBooking;
    // A booking that is moved keeps "rescheduled" until it is cancelled or done.
    const moved = new Date(before.start_time).getTime() !== new Date(booking.startTime).getTime();
    const status = booking.status === "scheduled" ? (moved ? "rescheduled" : before.status) : booking.status;
    const { data: updated, error } = await admin.from("call_bookings").update({ ...changes, status }).eq("id", before.id).select("*").single();
    if (error) throw error;
    const change = status === "cancelled" && before.status !== "cancelled" ? "cancelled" : moved ? "moved" : null;
    if (change && mode === "notify") after(() => sendChangeEmails(updated as CallBooking, change));
    return "updated";
  }

  const lead = await leadFor(booking);
  const studentId = lead?.student_id ?? null;
  // One call each: a second booking (Zoho's "Book another appointment", or a second tab) is still saved, so the
  // Super Admin sees it, and the alert asks them to cancel it in Zoho. No second CRM lead.
  const earlier = booking.status === "cancelled" ? null : await activeBookingFor({ studentId, email: booking.studentEmail });
  const hosts = await superAdminEmails();
  const { data: inserted, error } = await admin
    .from("call_bookings")
    .insert({
      ...changes,
      booking_id: booking.bookingId,
      status: booking.status,
      student_name: booking.studentName,
      student_email: booking.studentEmail,
      mentor_name: booking.hostName,
      mentor_email: booking.hostEmail ?? hosts[0],
      audience: lead?.audience ?? (studentId ? "standard" : "anonymous"),
      lead_id: lead?.id ?? null,
      student_id: studentId,
      mentor_id: await mentorOf(studentId),
      source_page: lead?.source_page ?? null
    })
    .select("*")
    .single();
  if (error) {
    // The same booking arriving twice at once: the other one saved it.
    if ((error as { code?: string }).code === "23505") return "already";
    throw error;
  }
  if (lead) {
    const { error: markError } = await admin.from("call_leads").update({ booked: true }).eq("id", lead.id);
    if (markError) logServerError("quick_call_lead_mark_failed", markError, { lead_id: lead.id });
  }
  const saved = inserted as CallBooking;
  if (booking.status === "cancelled") return "created";
  if (mode === "notify") {
    after(() => processNewBooking(saved, lead, hosts, earlier));
  } else {
    const zohoLeadId = earlier ? earlier.zoho_lead_id : lead ? await syncCrmLead(saved, lead) : null;
    if (zohoLeadId) await admin.from("call_bookings").update({ zoho_lead_id: zohoLeadId }).eq("id", saved.id);
  }
  return "created";
}

// ── After a booking: Zoho CRM lead, then the emails ───────────────────────

async function syncCrmLead(booking: CallBooking, lead: CallLead | null): Promise<string | null> {
  if (lead?.sync_status === "SUCCESS" && lead.zoho_lead_id) return lead.zoho_lead_id;
  const result = await createZohoLead({
    name: lead?.name ?? booking.student_name,
    email: lead?.email ?? booking.student_email,
    phone: lead?.phone,
    leadSource: LEAD_SOURCE,
    company: process.env.ZOHO_LEAD_COMPANY?.trim() || ZOHO_COMPANY,
    sourcePage: lead?.source_page ?? "Zoho Bookings",
    form: "Quick Call"
  });
  if (!result.ok) logServerError("quick_call_zoho_failed", new Error(result.error), { booking: booking.id });
  if (lead) {
    await createSupabaseAdminClient().from("call_leads").update(result.ok
      ? { zoho_lead_id: result.id, sync_status: "SUCCESS", sync_error: null, synced_at: new Date().toISOString(), sync_attempts: lead.sync_attempts + 1 }
      : { sync_status: "FAILED", sync_error: result.error, sync_attempts: lead.sync_attempts + 1 }).eq("id", lead.id);
  }
  return result.ok ? result.id : null;
}

function mail(title: string, rows: Array<[string, string]>, link: { label: string; url: string } | null, footer: string) {
  const text = [title, "", ...rows.map(([key, value]) => `${key}: ${value}`), ...(link ? ["", `${link.label}: ${link.url}`] : []), "", footer].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
<h2 style="margin:0 0 12px">${escapeHtml(title)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows
    .map(([key, value]) => `<tr><td style="color:#555">${escapeHtml(key)}</td><td><strong>${escapeHtml(value)}</strong></td></tr>`)
    .join("")}</table>
${link ? `<p style="margin:16px 0"><a href="${escapeHtml(link.url)}" style="background:#ffc524;color:#150035;padding:10px 16px;border-radius:6px;font-weight:bold;text-decoration:none">${escapeHtml(link.label)}</a></p>` : ""}
<p style="margin-top:16px;color:#555">${escapeHtml(footer)}</p></div>`;
  return { text, html };
}

const sender = () => process.env.RESEND_FROM?.trim() || `PGS Quick Call <${DEFAULT_NOTIFY}>`;

async function processNewBooking(booking: CallBooking, lead: CallLead | null, hosts: string[], earlier: CallBooking | null): Promise<void> {
  try {
    const when = callTimeLabel(booking.start_time, booking.timezone ?? undefined);
    if (earlier) {
      // A second call by the same person: no new CRM lead, no student email; the Super Admin cancels one in Zoho.
      const before = callTimeLabel(earlier.start_time, earlier.timezone ?? undefined);
      const result = await sendResendEmail({
        from: sender(),
        to: hosts,
        subject: `Second quick call booked: ${booking.student_name}. Please cancel one in Zoho`,
        ...mail("Second quick call booked", [
          ["Name", booking.student_name],
          ["Email", booking.student_email],
          ["Already booked", `${before} (${earlier.booking_id})`],
          ["New booking", `${when} (${booking.booking_id})`]
        ], null, "One call is allowed for each person. Cancel one of these in Zoho Bookings; the cancellation updates /ops/booking-calls.")
      });
      if (!result.ok) logServerError("quick_call_email_failed", new Error(result.error), { booking: booking.id });
      await createSupabaseAdminClient().from("call_bookings")
        .update({ zoho_lead_id: earlier.zoho_lead_id, email_status: result.ok ? "SENT" : "FAILED" }).eq("id", booking.id);
      return;
    }
    const zohoLeadId = await syncCrmLead(booking, lead);
    const team = mail(
      "New quick call",
      [
        ["Name", lead?.name ?? booking.student_name],
        ["Email", lead?.email ?? booking.student_email],
        ["Phone (WhatsApp)", lead?.phone || "Not given"],
        ["Type", lead?.audience === "standard" ? "Logged-in student" : "Not logged in"],
        ["When", when],
        ["From page", lead?.source_page ?? "Unknown"],
        ["Booking", booking.booking_id],
        ["Zoho CRM", zohoLeadId ? `Lead ${zohoLeadId}` : "Lead not created: see the server log"]
      ],
      booking.host_start_url ? { label: "Start the call", url: booking.host_start_url } : booking.meeting_url ? { label: "Join the call", url: booking.meeting_url } : null,
      "Every quick call is also listed at /ops/booking-calls."
    );
    const student = mail(
      "Your quick call with PGS is booked",
      [["When", when], ["Length", "15 minutes"]],
      booking.meeting_url ? { label: "Join the call", url: booking.meeting_url } : null,
      "Zoho Bookings also sent you a confirmation with a calendar invite. To change the time, use the link in that email."
    );
    const results = await Promise.all([
      sendResendEmail({ from: sender(), to: hosts, subject: `New quick call: ${lead?.name ?? booking.student_name}, ${when}`, ...team }),
      sendResendEmail({ from: sender(), to: [booking.student_email], subject: `Your PGS quick call: ${when}`, ...student })
    ]);
    for (const result of results) if (!result.ok) logServerError("quick_call_email_failed", new Error(result.error), { booking: booking.id });
    await createSupabaseAdminClient()
      .from("call_bookings")
      .update({ zoho_lead_id: zohoLeadId, email_status: results.every((result) => result.ok) ? "SENT" : "FAILED" })
      .eq("id", booking.id);
  } catch (error) {
    logServerError("quick_call_booking_process_failed", error, { booking: booking.id });
  }
}

async function sendChangeEmails(booking: CallBooking, change: "moved" | "cancelled"): Promise<void> {
  try {
    const when = callTimeLabel(booking.start_time, booking.timezone ?? undefined);
    const title = change === "cancelled" ? "Quick call cancelled" : "Quick call moved";
    const rows: Array<[string, string]> = [["Name", booking.student_name], ["Email", booking.student_email], [change === "cancelled" ? "Was" : "New time", when]];
    const results = await Promise.all([
      sendResendEmail({ from: sender(), to: await superAdminEmails(), subject: `${title}: ${booking.student_name}`, ...mail(title, rows, null, "See /ops/booking-calls.") }),
      sendResendEmail({
        from: sender(),
        to: [booking.student_email],
        subject: change === "cancelled" ? "Your PGS quick call is cancelled" : `Your PGS quick call moved: ${when}`,
        ...mail(title, [[change === "cancelled" ? "Was" : "New time", when]], change === "moved" && booking.meeting_url ? { label: "Join the call", url: booking.meeting_url } : null,
          change === "cancelled" ? "You can book a new time from any “Set Up a Quick Call” button." : "The join link is the same.")
      })
    ]);
    for (const result of results) if (!result.ok) logServerError("quick_call_email_failed", new Error(result.error), { booking: booking.id });
  } catch (error) {
    logServerError("quick_call_change_email_failed", error, { booking: booking.id });
  }
}
