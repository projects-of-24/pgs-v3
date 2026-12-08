import "server-only";
import { escapeHtml } from "@/lib/integrations/resend-mail";

/**
 * The webinar emails PGS sends (Zoho Meeting's API cannot schedule reminders or invite people
 * later). One message per recipient and kind; the worker sends them and logs who got each.
 */

export type WebinarMailKind = "mail_submitted" | "mail_created" | "mail_registered" | "mail_24h" | "mail_1h" | "mail_5m" | "mail_cancelled";
export type MailRecipient = { email: string; name: string | null; role: "teacher" | "admin" | "student" };
export type MailWebinar = {
  id: string;
  title: string;
  scheduled_at: string;
  duration_mins: number;
  creator_name: string | null;
  course_title: string | null;
  cancel_reason: string | null;
  start_link: string | null;
  /** Instant: it starts as soon as it's approved, so there is no time to show yet. */
  starts_on_approval?: boolean;
};
export type WebinarMail = { subject: string; html: string; text: string };

export const WEBINAR_MAIL_KINDS: readonly WebinarMailKind[] = ["mail_submitted", "mail_created", "mail_registered", "mail_24h", "mail_1h", "mail_5m", "mail_cancelled"];

/** Links in emails need the real site address; without it the job fails (and retries) rather than guess. */
function siteUrl(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").origin;
  } catch {
    throw new Error("NEXT_PUBLIC_SITE_URL is not set, so webinar emails cannot link back to PGS.");
  }
}

/** Where a learner joins: the PGS page that embeds the meeting (or links to it). Never the raw Zoho link. */
export function webinarJoinUrl(id: string): string {
  return `${siteUrl()}/webinars/${id}`;
}

/** "Wed, 30 Dec 2026, 7:23 pm IST" */
export function webinarWhen(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")}, ${part("day")} ${part("month")} ${part("year")}, ${part("hour")}:${part("minute")} ${part("dayPeriod").toLowerCase()} IST`;
}

const LEAD: Record<Exclude<WebinarMailKind, "mail_submitted" | "mail_created" | "mail_cancelled" | "mail_registered">, { subject: string; lead: string }> = {
  mail_24h: { subject: "Tomorrow", lead: "starts in 24 hours." },
  mail_1h: { subject: "In 1 hour", lead: "starts in 1 hour." },
  mail_5m: { subject: "Starting in 5 minutes", lead: "starts in 5 minutes. Join now." }
};

type Body = { subject: string; greeting: string; lines: string[]; button: { label: string; url: string } | null; after: string[] };

function compose(kind: WebinarMailKind, w: MailWebinar, to: MailRecipient): Body {
  const when = `${webinarWhen(w.scheduled_at)} · ${w.duration_mins} min`;
  const facts = [`When: ${when}`, ...(w.course_title ? [`Course: ${w.course_title}`] : []), ...(w.creator_name ? [`Presenter: ${w.creator_name}`] : [])];
  const greeting = `Hi ${to.name?.trim() || "there"},`;
  const join = { label: "Join the webinar", url: webinarJoinUrl(w.id) };
  const host = w.start_link ? { label: "Start the meeting on Zoho", url: w.start_link } : null;
  const admin = { label: "Open Webinars", url: `${siteUrl()}/ops/lms/admin/webinars?view=upcoming` };

  if (kind === "mail_submitted") {
    const when = w.starts_on_approval ? `When: as soon as it's approved · ${w.duration_mins} min` : facts[0];
    return {
      subject: `Waiting for approval: ${w.title}`,
      greeting,
      lines: [
        `${w.creator_name ?? "A teacher"} sent "${w.title}" for approval.`,
        when,
        ...facts.slice(1)
      ],
      button: { label: "Review it", url: `${siteUrl()}/ops/lms/admin/webinars?view=waiting` },
      after: [
        w.starts_on_approval
          ? "It starts as soon as it's approved: the Zoho meeting is set up at once and the teacher can start it."
          : "Approving it sets up the meeting on Zoho and emails the teacher their start link."
      ]
    };
  }

  if (kind === "mail_created") {
    if (to.role === "teacher") {
      return {
        subject: `Approved: ${w.title}`,
        greeting,
        lines: [`Your webinar "${w.title}" is approved and set up on Zoho Meeting.`, ...facts],
        button: host,
        after: [
          "You host it: start it from this link (keep it to yourself). You control the whiteboard, who can speak, and your co-hosts.",
          "Learners get their own join link from PGS, and reminders 24 hours, 1 hour and 5 minutes before."
        ]
      };
    }
    return {
      subject: `Webinar set up on Zoho: ${w.title}`,
      greeting,
      lines: [`"${w.title}" is approved and the Zoho meeting is ready.`, ...facts],
      button: admin,
      after: []
    };
  }
  if (kind === "mail_registered") {
    return {
      subject: `You're registered: ${w.title}`,
      greeting,
      lines: [`You're registered for "${w.title}".`, ...facts],
      button: join,
      after: ["We'll remind you 24 hours, 1 hour and 5 minutes before it starts. Join from a laptop to use the whiteboard."]
    };
  }
  if (kind === "mail_cancelled") {
    return {
      subject: `Cancelled: ${w.title}`,
      greeting,
      lines: [`"${w.title}", planned for ${webinarWhen(w.scheduled_at)}, is cancelled.`, ...(w.cancel_reason ? [`Reason: ${w.cancel_reason}`] : [])],
      button: to.role === "admin" ? admin : null,
      after: to.role === "student" ? ["We're sorry for the change."] : []
    };
  }
  const lead = LEAD[kind];
  return {
    subject: `${lead.subject}: ${w.title}`,
    greeting,
    lines: [`"${w.title}" ${lead.lead}`, ...facts],
    button: to.role === "teacher" ? host : join,
    after: to.role === "teacher" ? ["Start it a few minutes early so learners can get in."] : []
  };
}

export function buildWebinarMail(kind: WebinarMailKind, webinar: MailWebinar, to: MailRecipient): WebinarMail {
  const body = compose(kind, webinar, to);
  const text = [
    body.greeting,
    "",
    ...body.lines,
    ...(body.button ? ["", `${body.button.label}: ${body.button.url}`] : []),
    ...(body.after.length ? ["", ...body.after] : []),
    "",
    "— Purple Guide"
  ].join("\n");
  const button = body.button
    ? `<p style="margin:24px 0"><a href="${escapeHtml(body.button.url)}" style="background:#5b2a86;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(body.button.label)}</a></p>`
    : "";
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.5;max-width:560px;margin:0 auto;padding:24px">
<p>${escapeHtml(body.greeting)}</p>
${body.lines.map((line, i) => (i === 0 ? `<p>${escapeHtml(line)}</p>` : `<p style="margin:4px 0">${escapeHtml(line)}</p>`)).join("\n")}
${button}
${body.after.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n")}
<p style="color:#666">— Purple Guide</p>
</body></html>`;
  return { subject: body.subject, html, text };
}
