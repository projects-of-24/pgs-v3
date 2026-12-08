"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { istInputToIso, isoToIstInput, webinarZohoState, type LmsDiscussionStatus, type LmsRating, type LmsWebinar } from "@/features/lms/lms-community";
import { teachApi } from "@/features/lms/lms-teach-client";
import { lmsAskReason, lmsConfirm } from "@/features/lms/lms-dialog";

type Status = { kind: "ok" | "error"; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  return (
    <p className={`ops-lms-status ${status ? `ops-lms-status--${status.kind}` : ""}`} role={status?.kind === "error" ? "alert" : "status"} aria-live="polite">
      {status?.text ?? ""}
    </p>
  );
}

/** "Hide this rating? Learners stop seeing it." → title "Hide this rating?" and the rest as text. */
function splitQuestion(question: string): [string, string | undefined] {
  const at = question.indexOf("? ");
  return at < 0 ? [question, undefined] : [question.slice(0, at + 1), question.slice(at + 2).trim() || undefined];
}
const questionParts = (question: string) => {
  const [title, text] = splitQuestion(question);
  return { title, text };
};

/**
 * One button that posts to an LMS API and refreshes the page. confirm: asks first. reason: asks for
 * words (min characters) and sends them as `reason`; cancelling the prompt does nothing.
 */
function ActionButton({
  label,
  url,
  body = {},
  confirm,
  reason,
  ghost = true,
  ariaLabel
}: {
  label: string;
  url: string;
  body?: Record<string, unknown>;
  confirm?: string;
  reason?: { ask: string; min: number; optional?: boolean };
  ghost?: boolean;
  ariaLabel?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setError(null);
    let payload = body;
    if (reason) {
      const [title, text] = splitQuestion(reason.ask.replace(/\s*\(at least \d+ characters\)\.?/, "").replace(/([^.?!])$/, "$1."));
      const words = await lmsAskReason({ title, text, label: "Reason", min: reason.min, optional: reason.optional, confirm: label, danger: /reject|hide|cancel|remove|not approve|report/i.test(label) });
      if (words === null) return;
      payload = { ...body, reason: words };
    } else if (confirm && !(await lmsConfirm({ ...questionParts(confirm), confirm: label, danger: /hide|cancel|close|remove/i.test(label) }))) {
      return;
    }
    setBusy(true);
    const result = await teachApi(url, "POST", payload);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    router.refresh();
  }
  return (
    <span className="ops-lms-actions">
      <button type="button" className={ghost ? "ops-lms-btn ops-lms-btn--ghost" : "ops-lms-btn"} disabled={busy} onClick={run} aria-label={ariaLabel}>
        {busy ? "Saving…" : label}
      </button>
      {error ? (
        <span className="ops-lms-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

// ── Ratings ──

/** Creator: write or edit the one reply; it waits for approval either way. */
export function LmsRatingReply({ rating }: { rating: LmsRating }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(rating.reply?.reply ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);
  if (rating.status !== "approved") return null;
  if (!open) {
    return (
      <span className="ops-lms-actions">
        <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => setOpen(true)}>
          {rating.reply ? "Edit reply" : "Reply"}
        </button>
      </span>
    );
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return setMessage({ kind: "error", text: "Write your reply first." });
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/ratings/${rating.id}/reply`, "POST", { reply: text });
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    setOpen(false);
    router.refresh();
  }
  return (
    <form className="ops-lms-review-actions" onSubmit={send} noValidate>
      <label className="ops-lms-field">
        <span>Your reply to {rating.student_name}</span>
        <textarea className="ops-lms-input ops-lms-textarea" rows={3} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} />
        <small>Learners see it once the LMS team approves it. {text.length} / 2,000</small>
      </label>
      <div className="ops-lms-actions">
        <button type="submit" className="ops-lms-btn" disabled={busy}>
          {busy ? "Sending…" : "Send for approval"}
        </button>
        <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <StatusLine status={message} />
    </form>
  );
}

export function LmsRatingReport({ rating }: { rating: LmsRating }) {
  if (rating.status !== "approved" || rating.reported_at) return null;
  return (
    <ActionButton
      label="Report"
      ariaLabel={`Report ${rating.student_name}'s rating`}
      url={`/api/lms/teach/ratings/${rating.id}/report`}
      reason={{ ask: "Why should the LMS team look at this rating? (at least 5 characters)", min: 5 }}
    />
  );
}

/** Admin: approve or reject a waiting rating or reply. */
export function LmsRatingDecision({ kind, id, who, own }: { kind: "rating" | "reply"; id: string; who: string; own?: boolean }) {
  if (own) return <span className="ops-lms-hint">Your own reply: someone else approves it.</span>;
  const what = kind === "reply" ? "reply" : "rating";
  return (
    <span className="ops-lms-actions">
      <ActionButton label="Approve" ghost={false} ariaLabel={`Approve ${who}'s ${what}`} url={`/api/lms/admin/ratings/${id}/approve`} body={{ kind }} />
      <ActionButton
        label="Reject"
        ariaLabel={`Reject ${who}'s ${what}`}
        url={`/api/lms/admin/ratings/${id}/reject`}
        body={{ kind }}
        reason={{ ask: `Why is this ${what} rejected? Its writer sees this (at least 5 characters).`, min: 5 }}
      />
    </span>
  );
}

/** Admin: a live rating can be hidden; a hidden one shown again; a reported one kept or hidden. */
export function LmsRatingModeration({ rating }: { rating: LmsRating }) {
  if (rating.status === "hidden") {
    return <ActionButton label="Show again" url={`/api/lms/admin/ratings/${rating.id}/show`} confirm="Show this rating to learners again? It counts in the course rating." />;
  }
  if (rating.status !== "approved") return null;
  return (
    <span className="ops-lms-actions">
      {rating.reported ? <ActionButton label="Keep it" url={`/api/lms/admin/ratings/${rating.id}/keep`} confirm="Keep this rating live and close the report?" /> : null}
      <ActionButton label="Hide" url={`/api/lms/admin/ratings/${rating.id}/hide`} confirm="Hide this rating? Learners stop seeing it and it stops counting." />
    </span>
  );
}

// ── Discussions ──

export function LmsDiscussionReplyForm({ id, status }: { id: string; status: LmsDiscussionStatus }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return setMessage({ kind: "error", text: "Write your reply first." });
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/discussions/${id}/reply`, "POST", { body });
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    setBody("");
    setMessage({ kind: "ok", text: "Reply sent." });
    router.refresh();
  }
  return (
    <form className="ops-lms-review-actions" onSubmit={send} noValidate>
      <label className="ops-lms-field">
        <span>Your reply</span>
        <textarea className="ops-lms-input ops-lms-textarea" rows={4} maxLength={5000} value={body} onChange={(event) => setBody(event.target.value)} />
        <small>
          Everyone on the course sees your answer.{status === "closed" ? " Replying opens the question again." : ""} {body.length} / 5,000
        </small>
      </label>
      <div>
        <button type="submit" className="ops-lms-btn" disabled={busy}>
          {busy ? "Sending…" : "Send reply"}
        </button>
      </div>
      <StatusLine status={message} />
    </form>
  );
}

export function LmsDiscussionCloseButton({ id, closed }: { id: string; closed: boolean }) {
  return closed ? (
    <ActionButton label="Open again" url={`/api/lms/teach/discussions/${id}/reopen`} />
  ) : (
    <ActionButton label="Close question" url={`/api/lms/teach/discussions/${id}/close`} confirm="Close this question? It leaves Waiting. You can open it again." />
  );
}

// ── Webinars ──

/** Creator: schedule a webinar, or change one that still waits for approval. */
export function LmsWebinarForm({ courses, webinar }: { courses: { id: string; title: string }[]; webinar?: LmsWebinar }) {
  const router = useRouter();
  const [title, setTitle] = useState(webinar?.title ?? "");
  const [description, setDescription] = useState(webinar?.description ?? "");
  const [instant, setInstant] = useState(webinar?.starts_on_approval ?? false);
  const [at, setAt] = useState(webinar && !webinar.starts_on_approval ? isoToIstInput(webinar.scheduled_at) : "");
  const [mins, setMins] = useState(String(webinar?.duration_mins ?? 60));
  const [seats, setSeats] = useState(String(webinar?.max_seats ?? 100));
  const [courseId, setCourseId] = useState(webinar?.course_id ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    const scheduled = instant ? null : istInputToIso(at);
    if (title.trim().length < 3) return setMessage({ kind: "error", text: "Give the webinar a title of 3 to 150 characters." });
    if (!instant && !scheduled) return setMessage({ kind: "error", text: "Pick a date and time, or start it when approved." });
    const duration = Number(mins);
    const maxSeats = Number(seats);
    if (!Number.isInteger(duration) || duration < 15 || duration > 240) return setMessage({ kind: "error", text: "A webinar is 15 to 240 minutes long." });
    if (!Number.isInteger(maxSeats) || maxSeats < 1 || maxSeats > 1000) return setMessage({ kind: "error", text: "Seats can be 1 to 1000." });
    setBusy(true);
    const payload = { title, description, instant, scheduled_at: scheduled, duration_mins: duration, max_seats: maxSeats, course_id: courseId || null };
    const result = webinar
      ? await teachApi(`/api/lms/teach/webinars/${webinar.id}/save`, "POST", payload)
      : await teachApi("/api/lms/teach/webinars", "POST", payload);
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    router.push("/ops/lms/teach/webinars?saved=1");
    router.refresh();
  }

  return (
    <form className="ops-lms-form-grid" onSubmit={send} noValidate aria-label={webinar ? "Change webinar" : "Schedule a webinar"}>
      <label className="ops-lms-field is-wide">
        <span>Title</span>
        <input className="ops-lms-input" maxLength={150} value={title} placeholder="For example: Visa interview Q&A" onChange={(event) => setTitle(event.target.value)} />
      </label>
      <div className="ops-lms-field">
        <label className="ops-lms-field">
          <span>Date and time (India time)</span>
          <input className="ops-lms-input" type="datetime-local" value={instant ? "" : at} disabled={instant} onChange={(event) => setAt(event.target.value)} />
        </label>
        <label className="ops-lms-check">
          <input type="checkbox" checked={instant} onChange={(event) => setInstant(event.target.checked)} />
          <span>Start as soon as it&apos;s approved</span>
        </label>
        <small>{instant ? "The Zoho meeting is set up the moment an admin approves it, and you can start it straight away." : "At least 30 minutes from now."}</small>
      </div>
      <label className="ops-lms-field">
        <span>Length, in minutes</span>
        <input className="ops-lms-input" type="number" min={15} max={240} step={5} value={mins} onChange={(event) => setMins(event.target.value)} />
      </label>
      <label className="ops-lms-field">
        <span>Seats</span>
        <input className="ops-lms-input" type="number" min={1} max={1000} value={seats} onChange={(event) => setSeats(event.target.value)} />
      </label>
      <label className="ops-lms-field">
        <span>Course (optional)</span>
        <select className="ops-lms-select" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">Not linked to a course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </select>
      </label>
      <label className="ops-lms-field is-wide">
        <span>What it covers (optional)</span>
        <textarea className="ops-lms-input ops-lms-textarea" rows={4} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} />
        <small>{description.length} / 2,000</small>
      </label>
      <div className="is-wide" style={{ display: "grid", gap: 8 }}>
        <div className="ops-lms-actions">
          <button type="submit" className="ops-lms-btn" disabled={busy}>
            {busy ? "Saving…" : webinar ? "Save changes" : "Send for approval"}
          </button>
          {webinar ? (
            <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => router.push("/ops/lms/teach/webinars")}>
              Cancel
            </button>
          ) : null}
        </div>
        <StatusLine status={message} />
      </div>
    </form>
  );
}

export function LmsWebinarCancel({ webinar, side }: { webinar: LmsWebinar; side: "teach" | "admin" }) {
  if (webinar.status === "cancelled" || webinar.status === "rejected" || webinar.over) return null;
  const base = side === "teach" ? "/api/lms/teach/webinars" : "/api/lms/admin/webinars";
  return (
    <ActionButton
      label="Cancel webinar"
      ariaLabel={`Cancel ${webinar.title}`}
      url={`${base}/${webinar.id}/cancel`}
      reason={{
        ask: `Cancel "${webinar.title}"?${webinar.registered ? ` ${webinar.registered} learner(s) signed up.` : ""} Reason (optional):`,
        min: 0,
        optional: true
      }}
    />
  );
}

/**
 * Open the Zoho meeting: the teacher starts it as host, an admin joins to check it. Shown from
 * approval until it ends. The route redirects, so the Zoho link is never in the page.
 */
export function LmsWebinarOpen({ webinar, side }: { webinar: LmsWebinar; side: "teach" | "admin" }) {
  if (!webinar.can_open) return null;
  const href = side === "teach" ? `/api/lms/teach/webinars/${webinar.id}/start` : `/api/lms/admin/webinars/${webinar.id}/open`;
  const label = side === "teach" ? "Start meeting" : "Open meeting";
  return (
    <a className="ops-lms-btn" style={{ textDecoration: "none" }} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${webinar.title} (opens Zoho Meeting in a new tab)`}>
      {label}
    </a>
  );
}

/** Admin: send a webinar whose Zoho handoff gave up to Zoho again. */
export function LmsWebinarZohoRetry({ webinar }: { webinar: LmsWebinar }) {
  if (!webinarZohoState(webinar).failed) return null;
  return <ActionButton label="Retry Zoho" ariaLabel={`Send ${webinar.title} to Zoho again`} url={`/api/lms/admin/webinars/${webinar.id}/zoho-retry`} />;
}

export function LmsWebinarDecision({ webinar, own }: { webinar: LmsWebinar; own: boolean }) {
  if (webinar.status !== "pending_approval") return null;
  if (own) return <span className="ops-lms-hint">Your own webinar: someone else approves it.</span>;
  return (
    <span className="ops-lms-actions">
      <ActionButton label="Approve" ghost={false} ariaLabel={`Approve ${webinar.title}`} url={`/api/lms/admin/webinars/${webinar.id}/approve`} />
      <ActionButton
        label="Turn down"
        ariaLabel={`Turn down ${webinar.title}`}
        url={`/api/lms/admin/webinars/${webinar.id}/reject`}
        reason={{ ask: "Why is it not approved? The creator sees this (at least 5 characters).", min: 5 }}
      />
    </span>
  );
}
