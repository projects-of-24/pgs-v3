"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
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

/** Claim / approve / request changes on one review. */
export function LmsReviewActions({
  reviewId,
  status,
  claimedByMe,
  blockedReason
}: {
  reviewId: string;
  status: string;
  claimedByMe: boolean;
  /** Why this person can't decide (own course, Super Admin only), or null. */
  blockedReason: string | null;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);
  const open = status === "waiting" || status === "in_review";

  async function act(action: "claim" | "approve" | "changes", done: string) {
    setBusy(true);
    const result = await teachApi(`/api/lms/admin/reviews/${reviewId}/${action}`, "POST", action === "claim" ? {} : { note });
    setBusy(false);
    setMessage({ kind: result.ok ? "ok" : "error", text: result.ok ? done : result.message });
    if (result.ok) {
      setNote("");
      router.refresh();
    }
  }

  if (!open) return <p className="ops-lms-muted">This review is closed.</p>;
  if (blockedReason) return <div className="ops-lms-note" role="note">{blockedReason}</div>;
  return (
    <div className="ops-lms-review-actions">
      {!claimedByMe ? (
        <div>
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy} onClick={() => void act("claim", "You're reviewing this course now.")}>
            {status === "in_review" ? "Take over this review" : "Start review"}
          </button>
        </div>
      ) : null}
      <label className="ops-lms-field">
        <span>Note to the creator</span>
        <textarea
          className="ops-lms-input ops-lms-textarea"
          rows={4}
          maxLength={2000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <small>Needed when you ask for changes. Optional when you approve.</small>
      </label>
      <div className="ops-lms-actions" style={{ justifyContent: "flex-start" }}>
        <button
          type="button"
          className="ops-lms-btn"
          disabled={busy}
          onClick={async () => {
            if (await lmsConfirm({ title: "Approve and publish?", text: "This version goes live and learners will see it.", confirm: "Approve and publish" }))
              void act("approve", "Approved and published.");
          }}
        >
          Approve and publish
        </button>
        <button
          type="button"
          className="ops-lms-btn ops-lms-btn--danger"
          disabled={busy}
          onClick={() => {
            if (note.trim().length < 5) {
              setMessage({ kind: "error", text: "Tell the creator what to change (at least 5 characters)." });
              return;
            }
            void act("changes", "Sent back to the creator with your note.");
          }}
        >
          Ask for changes
        </button>
      </div>
      <StatusLine status={message} />
    </div>
  );
}

/** Archive (with a reason) or restore a course. */
export function LmsCourseStatusActions({ courseId, title, status, compact }: { courseId: string; title: string; status: string; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  async function act(action: "archive" | "restore") {
    let reason = "";
    if (action === "archive") {
      const words = await lmsAskReason({
        title: `Archive ${title}?`,
        text: "It comes off sale and can't be changed. Students who already have it keep access.",
        label: "Reason (shown to the teacher)",
        confirm: "Archive course",
        danger: true
      });
      if (words === null) return;
      reason = words;
    } else if (!(await lmsConfirm({ title: `Restore ${title}?`, text: "It goes back to how it was before it was archived.", confirm: "Restore" }))) {
      return;
    }
    setBusy(true);
    const result = await teachApi(`/api/lms/admin/courses/${courseId}/${action}`, "POST", { reason });
    setBusy(false);
    setMessage({ kind: result.ok ? "ok" : "error", text: result.ok ? (action === "archive" ? "Archived." : "Restored.") : result.message });
    if (result.ok) router.refresh();
  }

  return (
    <span className="ops-lms-actions" style={compact ? undefined : { justifyContent: "flex-start" }}>
      {status === "archived" ? (
        <button type="button" className="ops-lms-icon-btn" disabled={busy} onClick={() => void act("restore")}>
          Restore
        </button>
      ) : (
        <button type="button" className="ops-lms-icon-btn ops-lms-icon-btn--danger" disabled={busy} onClick={() => void act("archive")}>
          Archive
        </button>
      )}
      {message?.kind === "error" ? (
        <span className="ops-lms-error" role="alert">
          {message.text}
        </span>
      ) : null}
    </span>
  );
}

type StudentHit = { student_id: string; full_name: string; pgs_code: string | null; email: string | null };

/** Give a published course to a PGS student: search the student, pick the course, give a reason. */
export function LmsGiveAccessForm({ courses }: { courses: { course_id: string; title: string; creator_name: string }[] }) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<StudentHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [student, setStudent] = useState<StudentHit | null>(null);
  const [courseId, setCourseId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Status>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const q = query.trim();
    if (student || q.length < 2) return;
    timer.current = setTimeout(async () => {
      setSearching(true);
      const result = await teachApi(`/api/lms/admin/students?q=${encodeURIComponent(q)}`, "GET");
      setSearching(false);
      setHits(result.ok && Array.isArray(result.data.students) ? (result.data.students as StudentHit[]) : []);
    }, 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, student]);

  // Results only show for the current search (a stale list is hidden, not cleared in the effect).
  const visibleHits = student || query.trim().length < 2 ? [] : hits;

  async function give(event: FormEvent) {
    event.preventDefault();
    if (!student) return setMessage({ kind: "error", text: "Pick a student from the search." });
    if (!courseId) return setMessage({ kind: "error", text: "Pick a course." });
    if (reason.trim().length < 3) return setMessage({ kind: "error", text: "Give a reason (at least 3 characters)." });
    setBusy(true);
    const result = await teachApi("/api/lms/admin/access", "POST", { student_id: student.student_id, course_id: courseId, reason });
    setBusy(false);
    if (!result.ok) return setMessage({ kind: "error", text: result.message });
    const course = courses.find((item) => item.course_id === courseId);
    setMessage({ kind: "ok", text: `Gave "${course?.title ?? "the course"}" to ${student.full_name || "the student"}.` });
    setStudent(null);
    setQuery("");
    setReason("");
    router.refresh();
  }

  return (
    <form className="ops-lms-form-grid" onSubmit={give} noValidate>
      <div className="ops-lms-field ops-lms-student-pick">
        <label htmlFor={`${listId}-q`} style={{ fontWeight: 650, fontSize: 14 }}>
          Student
        </label>
        {student ? (
          <div className="ops-lms-picked">
            <span>
              <strong>{student.full_name || "No name"}</strong>
              <small>
                {student.pgs_code} · {student.email}
              </small>
            </span>
            <button type="button" className="ops-lms-icon-btn" onClick={() => setStudent(null)}>
              Change
            </button>
          </div>
        ) : (
          <>
            <input
              id={`${listId}-q`}
              className="ops-lms-input"
              placeholder="Name, PGS code or email"
              value={query}
              autoComplete="off"
              role="combobox"
              aria-expanded={visibleHits.length > 0}
              aria-controls={`${listId}-list`}
              onChange={(event) => setQuery(event.target.value)}
            />
            {visibleHits.length ? (
              <ul id={`${listId}-list`} role="listbox" className="ops-lms-suggest">
                {visibleHits.map((hit) => (
                  <li key={hit.student_id} role="option" aria-selected="false">
                    <button type="button" onClick={() => setStudent(hit)}>
                      <strong>{hit.full_name || "No name"}</strong>
                      <small>
                        {hit.pgs_code} · {hit.email}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <small>{searching ? "Searching…" : query.trim().length >= 2 && !visibleHits.length ? "No PGS student matches." : "Type at least 2 characters."}</small>
          </>
        )}
      </div>
      <label className="ops-lms-field">
        <span>Course</span>
        <select className="ops-lms-select" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">{courses.length ? "Choose a published course" : "No published courses yet"}</option>
          {courses.map((course) => (
            <option key={course.course_id} value={course.course_id}>
              {course.title} ({course.creator_name})
            </option>
          ))}
        </select>
      </label>
      <label className="ops-lms-field is-wide">
        <span>Reason</span>
        <input className="ops-lms-input" maxLength={500} value={reason} placeholder="For example: scholarship winner" onChange={(event) => setReason(event.target.value)} />
      </label>
      <div className="is-wide" style={{ display: "grid", gap: 8 }}>
        <div>
          <button type="submit" className="ops-lms-btn" disabled={busy}>
            Give course
          </button>
        </div>
        <StatusLine status={message} />
      </div>
    </form>
  );
}

/** Remove access that was given here (asks for a reason). */
export function LmsRemoveAccessButton({ enrolmentId, label }: { enrolmentId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="ops-lms-actions">
      <button
        type="button"
        className="ops-lms-icon-btn ops-lms-icon-btn--danger"
        disabled={busy}
        aria-label={`Remove ${label}`}
        onClick={async () => {
          const reason = await lmsAskReason({
            title: `Remove ${label}?`,
            text: "They lose access to this course straight away.",
            label: "Reason",
            confirm: "Remove access",
            danger: true
          });
          if (reason === null) return;
          setBusy(true);
          const result = await teachApi(`/api/lms/admin/access/${enrolmentId}`, "DELETE", { reason });
          setBusy(false);
          if (!result.ok) return setError(result.message);
          router.refresh();
        }}
      >
        Remove
      </button>
      {error ? (
        <span className="ops-lms-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
