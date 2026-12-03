"use client";

import { useState } from "react";
import type { LmsCourseDetail } from "@/features/lms/lms-course-types";
import { teachApi } from "@/features/lms/lms-teach-client";
import type { CourseTemplate } from "@/features/lms/lms-template";
import { lmsConfirm } from "@/features/lms/lms-dialog";

const dateTime = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Does sending this course go through the review queue (true) or publish straight away (false)? */
export function needsReview(course: LmsCourseDetail, template: CourseTemplate): boolean {
  if (template.review_frequency === "never") return false;
  if (template.review_frequency === "every_change") return true;
  return !course.is_published_before;
}

/**
 * The "what happens next" box above the checklist: send for review / publish, withdraw,
 * start a new draft of a live course.
 */
export function LmsCourseWorkflow({
  course,
  template,
  ready,
  onCourse,
  onMessage
}: {
  course: LmsCourseDetail;
  template: CourseTemplate;
  ready: boolean;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: (kind: "ok" | "error", text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const review = needsReview(course, template);

  async function act(action: string, body: unknown, done: (data: Record<string, unknown>) => string) {
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}/${action}`, "POST", body);
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? done(result.data) : result.message);
    return result.ok;
  }

  if (course.status === "archived") {
    return (
      <div className="ops-lms-workflow">
        <p>The LMS team archived this course. Learners who have it keep it; it can&apos;t be changed or sold.</p>
      </div>
    );
  }

  if (course.draft_status === "pending_review") {
    return (
      <div className="ops-lms-workflow">
        <p>
          <strong>Waiting for review</strong>
          {course.review?.submitted_at ? ` since ${dateTime.format(new Date(course.review.submitted_at))}` : ""}.
          {course.review?.status === "in_review" ? " A reviewer is looking at it now." : ""}
        </p>
        <button
          type="button"
          className="ops-lms-btn ops-lms-btn--ghost"
          disabled={busy}
          onClick={async () => {
            if (await lmsConfirm({ title: "Take this course back from review?", text: "You can send it again later.", confirm: "Withdraw" })) {
              void act("withdraw", {}, () => "Taken back from review. You can edit it again.");
            }
          }}
        >
          Withdraw from review
        </button>
      </div>
    );
  }

  if (!course.draft_status && course.is_published_before) {
    return (
      <div className="ops-lms-workflow">
        <p>
          <strong>Live</strong> (version {course.live_version_no}). To change it, start a draft; learners keep seeing the live
          version until the draft is published.
        </p>
        <button type="button" className="ops-lms-btn" disabled={busy} onClick={() => void act("new-draft", {}, () => "Draft started. Edit away.")}>
          Make changes
        </button>
      </div>
    );
  }

  if (!course.editable) return null;
  return (
    <div className="ops-lms-workflow">
      {review ? (
        <label className="ops-lms-field">
          <span>Note for the reviewer (optional)</span>
          <textarea className="ops-lms-input ops-lms-textarea" rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
      ) : (
        <p className="ops-lms-hint" style={{ margin: 0 }}>
          The course template doesn&apos;t ask for a review of this change, so it goes live straight away.
        </p>
      )}
      <button
        type="button"
        className="ops-lms-btn"
        disabled={busy || !ready}
        onClick={() =>
          void act("submit", { note }, (data) =>
            data.result === "published" ? "Published. Learners see it now." : "Sent for review. You'll see the result here."
          ).then((ok) => {
            if (ok) setNote("");
          })
        }
      >
        {review ? "Send for review" : "Publish"}
      </button>
      {!ready ? <small className="ops-lms-hint">Finish the list below first.</small> : null}
    </div>
  );
}
