"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { teachApi } from "@/features/lms/lms-teach-client";
import { lmsConfirm } from "@/features/lms/lms-dialog";

type Status = { kind: "ok" | "error"; text: string } | null;
type Priority = "low" | "normal" | "high";
type TicketStatus = "open" | "in_progress" | "resolved" | "closed";

function StatusLine({ status }: { status: Status }) {
  return (
    <p className={`ops-lms-status ${status ? `ops-lms-status--${status.kind}` : ""}`} role={status?.kind === "error" ? "alert" : "status"} aria-live="polite">
      {status?.text ?? ""}
    </p>
  );
}

/** Creator: raise a ticket with the LMS team. */
export function LmsNewTicketForm({ courses }: { courses: { id: string; title: string }[] }) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [details, setDetails] = useState("");
  const [courseId, setCourseId] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (subject.trim().length < 3) return setMessage({ kind: "error", text: "Write a subject (at least 3 characters)." });
    if (details.trim().length < 10) return setMessage({ kind: "error", text: "Tell us what happened (at least 10 characters)." });
    setBusy(true);
    const result = await teachApi("/api/lms/teach/help", "POST", { subject, details, course_id: courseId || null, priority });
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    router.push(`/ops/lms/teach/help/${String(result.data.id)}`);
  }

  return (
    <form className="ops-lms-form-grid" onSubmit={send} noValidate>
      <label className="ops-lms-field is-wide">
        <span>Subject</span>
        <input className="ops-lms-input" maxLength={160} value={subject} placeholder="For example: file upload stops at 90%" onChange={(event) => setSubject(event.target.value)} />
      </label>
      <label className="ops-lms-field">
        <span>Course (optional)</span>
        <select className="ops-lms-select" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">Not about one course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </select>
      </label>
      <label className="ops-lms-field">
        <span>Priority</span>
        <select className="ops-lms-select" value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High: it stops me working</option>
        </select>
      </label>
      <label className="ops-lms-field is-wide">
        <span>What happened?</span>
        <textarea className="ops-lms-input ops-lms-textarea" rows={6} maxLength={8000} value={details} onChange={(event) => setDetails(event.target.value)} />
        <small>Say what you were doing, what you expected and what you saw. {details.length} / 8,000</small>
      </label>
      <div className="is-wide" style={{ display: "grid", gap: 8 }}>
        <div>
          <button type="submit" className="ops-lms-btn" disabled={busy}>
            {busy ? "Sending…" : "Raise ticket"}
          </button>
        </div>
        <StatusLine status={message} />
      </div>
    </form>
  );
}

/** Reply box on a ticket, for the creator (teach) or the Support desk (desk). */
export function LmsTicketReplyForm({ ticketId, side, status }: { ticketId: string; side: "teach" | "desk"; status: TicketStatus }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  if (status === "closed") {
    return <p className="ops-lms-muted">{side === "teach" ? "This ticket is closed. Raise a new one if you still need help." : "This ticket is closed."}</p>;
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return setMessage({ kind: "error", text: "Write your reply first." });
    setBusy(true);
    const base = side === "teach" ? "/api/lms/teach/help" : "/api/lms/admin/support";
    const result = await teachApi(`${base}/${ticketId}/reply`, "POST", { body });
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    setBody("");
    setMessage({ kind: "ok", text: "Reply sent." });
    router.refresh();
  }

  return (
    <form className="ops-lms-review-actions" onSubmit={send} noValidate>
      <label className="ops-lms-field">
        <span>{side === "teach" ? "Your reply" : "Reply to the creator"}</span>
        <textarea className="ops-lms-input ops-lms-textarea" rows={4} maxLength={8000} value={body} onChange={(event) => setBody(event.target.value)} />
        {side === "teach" && status === "resolved" ? <small>Replying opens the ticket again.</small> : null}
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

/** Creator closes their own ticket. */
export function LmsTicketCloseButton({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="ops-lms-actions">
      <button
        type="button"
        className="ops-lms-icon-btn"
        disabled={busy}
        onClick={async () => {
          if (!(await lmsConfirm({ title: "Close this ticket?", text: "You can't reply on it after that.", confirm: "Close ticket" }))) return;
          setBusy(true);
          const result = await teachApi(`/api/lms/teach/help/${ticketId}/close`, "POST", {});
          setBusy(false);
          if (!result.ok) return setError(result.message);
          router.refresh();
        }}
      >
        Close ticket
      </button>
      {error ? (
        <span className="ops-lms-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Support desk: status, priority and "take it". */
export function LmsDeskTicketControls({
  ticketId,
  status,
  priority,
  assignedToMe
}: {
  ticketId: string;
  status: TicketStatus;
  priority: Priority;
  assignedToMe: boolean;
}) {
  const router = useRouter();
  const [nextStatus, setNextStatus] = useState<TicketStatus>(status);
  const [nextPriority, setNextPriority] = useState<Priority>(priority);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  async function save(take: boolean) {
    setBusy(true);
    const result = await teachApi(`/api/lms/admin/support/${ticketId}/set`, "POST", { status: nextStatus, priority: nextPriority, take });
    setBusy(false);
    setMessage({ kind: result.ok ? "ok" : "error", text: result.ok ? (take ? "The ticket is yours now." : "Saved.") : result.message });
    if (result.ok) router.refresh();
  }

  return (
    <div className="ops-lms-review-actions">
      <label className="ops-lms-field">
        <span>Status</span>
        <select className="ops-lms-select" value={nextStatus} onChange={(event) => setNextStatus(event.target.value as TicketStatus)}>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
      </label>
      <label className="ops-lms-field">
        <span>Priority</span>
        <select className="ops-lms-select" value={nextPriority} onChange={(event) => setNextPriority(event.target.value as Priority)}>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
        </select>
      </label>
      <div className="ops-lms-actions" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="ops-lms-btn" disabled={busy} onClick={() => void save(false)}>
          Save
        </button>
        {!assignedToMe ? (
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy} onClick={() => void save(true)}>
            Take this ticket
          </button>
        ) : null}
      </div>
      <StatusLine status={message} />
    </div>
  );
}
