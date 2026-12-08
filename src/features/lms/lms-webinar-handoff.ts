import "server-only";
import { buildWebinarMail, WEBINAR_MAIL_KINDS, type MailRecipient, type WebinarMailKind } from "@/features/lms/lms-webinar-mail";
import { sendResendBatch, type MailMessage, type MailResult } from "@/lib/integrations/resend-mail";
import { createZohoMeeting, deleteZohoMeeting, findZohoMeeting, isZohoMeetingEnabled } from "@/lib/integrations/zoho-meeting";
import { logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * The PGS → Zoho Meeting worker. The database queues jobs (see 20261224100000 and 20261225100000):
 * create / cancel the meeting on Zoho, and the webinar emails. This claims due jobs, runs each and
 * reports back; the database decides retries and when to give up.
 */

export type HandoffJob = {
  job_id: number;
  action: "create" | "cancel" | WebinarMailKind;
  attempts: number;
  create_status: string | null;
  recipients: MailRecipient[];
  webinar: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    scheduled_at: string;
    duration_mins: number;
    course_title: string | null;
    creator_name: string | null;
    creator_email: string | null;
    presenter_zuid: string | null;
    cancel_reason: string | null;
    starts_on_approval?: boolean;
    zoho_key: string | null;
    start_link: string | null;
    join_link: string | null;
    embed_url: string | null;
  };
};

type ZohoAnswer = { provider: "zoho_meeting"; key: string; join_link: string | null; start_link: string | null; embed_url: string | null };
export type HandoffOutcome =
  | { outcome: "sent"; zoho?: ZohoAnswer; sent?: string[] }
  | { outcome: "skipped"; error: string }
  | { outcome: "retry"; error: string; sent?: string[] };

export type HandoffDeps = {
  create: typeof createZohoMeeting;
  find: typeof findZohoMeeting;
  remove: typeof deleteZohoMeeting;
  sendBatch: (messages: MailMessage[]) => Promise<MailResult[]>;
  now: () => number;
  from: () => string;
};

const realDeps: HandoffDeps = {
  create: createZohoMeeting,
  find: findZohoMeeting,
  remove: deleteZohoMeeting,
  sendBatch: sendResendBatch,
  now: () => Date.now(),
  from: () => process.env.LMS_MAIL_FROM?.trim() || process.env.RESEND_FROM?.trim() || ""
};

function answer(made: { key: string; joinLink: string | null; startLink: string | null; embedUrl: string | null }): ZohoAnswer {
  return { provider: "zoho_meeting", key: made.key, join_link: made.joinLink, start_link: made.startLink, embed_url: made.embedUrl };
}

/** Reminders that would arrive after the start are not sent late. */
const REMINDER_LATEST: Partial<Record<WebinarMailKind, number>> = { mail_24h: 0, mail_1h: 0, mail_5m: 0 };

async function handleMail(job: HandoffJob, kind: WebinarMailKind, deps: HandoffDeps): Promise<HandoffOutcome> {
  const w = job.webinar;
  if (kind === "mail_submitted") {
    if (w.status !== "pending_approval") return { outcome: "skipped", error: "Already decided or withdrawn." };
  } else if (kind !== "mail_cancelled" && w.status !== "scheduled") {
    return { outcome: "skipped", error: "The webinar is no longer approved." };
  }
  if (kind in REMINDER_LATEST && deps.now() >= Date.parse(w.scheduled_at)) return { outcome: "skipped", error: "Too late: the webinar already started." };
  if (job.recipients.length === 0) return { outcome: "sent", sent: [] };
  const from = deps.from();
  if (!from) return { outcome: "retry", error: "No sender: set LMS_MAIL_FROM (or RESEND_FROM) to an address on the verified domain." };

  const messages = job.recipients.map((to) => {
    const mail = buildWebinarMail(kind, w, to);
    return { from, to: [to.email], subject: mail.subject, html: mail.html, text: mail.text };
  });
  const results = await deps.sendBatch(messages);
  const sent: string[] = [];
  const errors: string[] = [];
  job.recipients.forEach((to, index) => {
    const result = results[index];
    if (result?.ok) sent.push(to.email);
    else errors.push(`${to.role}: ${result?.error ?? "not sent"}`);
  });
  if (errors.length) return { outcome: "retry", error: `${errors.length} of ${job.recipients.length} not sent. ${errors[0]}`, sent };
  return { outcome: "sent", sent };
}

/** What to do with one job. Pure apart from the calls in deps, so it is tested with fakes. */
export async function handleHandoffJob(job: HandoffJob, deps: HandoffDeps = realDeps): Promise<HandoffOutcome> {
  const w = job.webinar;
  if ((WEBINAR_MAIL_KINDS as readonly string[]).includes(job.action)) return handleMail(job, job.action as WebinarMailKind, deps);

  if (job.action === "create") {
    if (w.zoho_key) return { outcome: "sent" };
    if (w.status !== "scheduled") return { outcome: "skipped", error: "No longer approved, so it was not set up on Zoho." };
    // A retry: the first try may have reached Zoho with its answer lost. Adopt that one, don't make two.
    if (job.attempts > 1) {
      const found = await deps.find(w.title, w.scheduled_at);
      if (found) return { outcome: "sent", zoho: answer(found) };
    }
    const made = await deps.create({
      title: w.title,
      description: w.description,
      scheduledAt: w.scheduled_at,
      durationMins: w.duration_mins,
      creatorName: w.creator_name,
      courseTitle: w.course_title,
      presenterZuid: w.presenter_zuid
    });
    return made.ok ? { outcome: "sent", zoho: answer(made.value) } : { outcome: "retry", error: made.error };
  }

  if (!w.zoho_key) {
    if (job.create_status === "processing" || job.create_status === "pending") {
      return { outcome: "retry", error: "Waiting for the meeting to finish being set up on Zoho." };
    }
    return { outcome: "skipped", error: "It never reached Zoho, so there was nothing to cancel there." };
  }
  const removed = await deps.remove(w.zoho_key);
  return removed.ok ? { outcome: "sent" } : { outcome: "retry", error: removed.error };
}

/** Runs due jobs (for one webinar, or the oldest due). Never throws: it runs in after() and cron. */
export async function runWebinarHandoff(options: { webinarId?: string; limit?: number } = {}): Promise<{ processed: number; enabled: boolean }> {
  if (!isZohoMeetingEnabled()) return { processed: 0, enabled: false };
  let processed = 0;
  try {
    const client = createSupabaseAdminClient();
    // For one webinar, go round again so what a job queues (the "created" email after the create) goes out now.
    for (let round = 0; round < (options.webinarId ? 3 : 1); round += 1) {
      const { data, error } = await client.rpc("lms_webinar_handoff_claim", { p_webinar: options.webinarId ?? null, p_limit: options.limit ?? 10 });
      if (error) throw error;
      const jobs = (data ?? []) as HandoffJob[];
      if (jobs.length === 0) break;
      for (const job of jobs) {
        let result: HandoffOutcome;
        try {
          result = await handleHandoffJob(job);
        } catch (jobError) {
          result = { outcome: "retry", error: jobError instanceof Error ? jobError.message : "Handoff failed." };
        }
        const { error: doneError } = await client.rpc("lms_webinar_handoff_done", {
          p_job: job.job_id,
          p_outcome: result.outcome,
          p_error: result.outcome === "sent" ? null : result.error,
          p_zoho: result.outcome === "sent" ? (result.zoho ?? null) : null,
          p_sent: result.outcome === "skipped" ? null : (result.sent ?? null)
        });
        if (doneError) logServerError("lms_webinar_handoff_done_failed", doneError, { job_id: job.job_id, webinar_id: job.webinar.id });
        if (result.outcome === "retry") {
          logServerError("lms_webinar_handoff_retry", new Error(result.error), { job_id: job.job_id, webinar_id: job.webinar.id, action: job.action, attempts: job.attempts });
        }
        processed += 1;
      }
    }
  } catch (error) {
    logServerError("lms_webinar_handoff_failed", error, { webinar_id: options.webinarId ?? null });
  }
  return { processed, enabled: true };
}
