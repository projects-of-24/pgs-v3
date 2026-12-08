/** Shared (client-safe) types and words for Ratings and reviews, Discussions and Webinars. */

export type LmsRatingStats = { average: number | null; count: number; spread: Record<"1" | "2" | "3" | "4" | "5", number> };

export type LmsRatingStatus = "pending" | "approved" | "rejected" | "hidden";
export type LmsReplyStatus = "pending" | "approved" | "rejected";

export type LmsRating = {
  id: string;
  rating: number;
  review: string | null;
  status: LmsRatingStatus;
  created_at: string;
  rejection_reason: string | null;
  student_name: string;
  pgs_code: string | null;
  course_id: string;
  course_title: string;
  creator_id: string;
  creator_name: string;
  reported: boolean;
  report_reason: string | null;
  reported_at: string | null;
  report_decided_at: string | null;
  reply: { id: string; reply: string; status: LmsReplyStatus; updated_at: string; rejection_reason: string | null } | null;
};

export const RATING_STATUS: Record<LmsRatingStatus, { label: string; chip: string }> = {
  pending: { label: "Waiting for approval", chip: "review-waiting" },
  approved: { label: "Live", chip: "ok" },
  rejected: { label: "Rejected", chip: "review-changes_requested" },
  hidden: { label: "Hidden", chip: "muted" }
};
export const REPLY_STATUS: Record<LmsReplyStatus, { label: string; chip: string }> = {
  pending: { label: "Reply waiting for approval", chip: "review-waiting" },
  approved: { label: "Reply live", chip: "ok" },
  rejected: { label: "Reply rejected", chip: "review-changes_requested" }
};

/** "★★★★☆" for 4. */
export const stars = (n: number) => "★★★★★".slice(0, Math.max(0, Math.min(5, n))) + "☆☆☆☆☆".slice(0, 5 - Math.max(0, Math.min(5, n)));

export type LmsDiscussionStatus = "open" | "answered" | "closed";
export const DISCUSSION_STATUS: Record<LmsDiscussionStatus, { label: string; chip: string }> = {
  open: { label: "Waiting for you", chip: "review-waiting" },
  answered: { label: "Answered", chip: "ok" },
  closed: { label: "Closed", chip: "muted" }
};

export type LmsDiscussionRow = {
  id: string;
  title: string | null;
  body: string;
  status: LmsDiscussionStatus;
  created_at: string;
  last_at: string;
  student_name: string;
  pgs_code: string | null;
  course_id: string;
  course_title: string;
  lesson_title: string | null;
  replies: number;
  last_from: "student" | "creator";
};

/** One question on the Discussions board (as OAS), with its replies and, in a By … view, its box. */
export type LmsBoardQuestion = {
  id: string;
  title: string | null;
  body: string;
  status: LmsDiscussionStatus;
  created_at: string;
  last_at: string;
  student_name: string;
  pgs_code: string | null;
  course_id: string;
  course_title: string;
  lesson_title: string | null;
  group: { key: string; label: string; total: number } | null;
  replies: { id: string; sender_kind: "student" | "creator"; body: string; at: string; name: string }[];
};
export type LmsDiscussionBoard = { total: number; page: number; rows: LmsBoardQuestion[] };

export type LmsDiscussionDetail = {
  id: string;
  title: string | null;
  body: string;
  status: LmsDiscussionStatus;
  created_at: string;
  answered_at: string | null;
  student_name: string;
  pgs_code: string | null;
  course_id: string;
  course_title: string;
  lesson_title: string | null;
  creator_name: string;
  replies: { id: string; sender_kind: "student" | "creator"; body: string; at: string; name: string }[];
};

export type LmsWebinarStatus = "pending_approval" | "scheduled" | "live" | "ended" | "cancelled" | "rejected";
export type LmsWebinar = {
  id: string;
  title: string;
  description: string | null;
  status: LmsWebinarStatus;
  scheduled_at: string;
  duration_mins: number;
  ends_at: string;
  over: boolean;
  max_seats: number | null;
  registered: number;
  seats_left: number;
  course_id: string | null;
  course_title: string | null;
  creator_id: string;
  creator_name: string;
  decision_reason: string | null;
  reviewed_at: string | null;
  reviewed_name: string | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
  meeting_ready: boolean;
  on_zoho: boolean;
  /** Instant: it starts as soon as an admin approves it. */
  starts_on_approval: boolean;
  /** Approved, on Zoho and not over: the boards show Start / Open meeting. */
  can_open: boolean;
  handoff: LmsWebinarHandoff | null;
  created_at: string;
};
/** The latest PGS → Zoho Meeting handoff ("disabled" means skipped: nothing to do on Zoho). */
export type LmsWebinarHandoff = {
  action: "create" | "cancel";
  status: "pending" | "processing" | "sent" | "failed" | "disabled";
  attempts: number;
  error: string | null;
  at: string | null;
};

/** What the card says about Zoho Meeting. failed: the admin can Retry. */
export function webinarZohoState(w: Pick<LmsWebinar, "status" | "handoff">): { text: string; failed: boolean; muted: boolean } {
  const h = w.handoff;
  if (w.status === "pending_approval") return { text: "Set up on Zoho Meeting once approved", failed: false, muted: true };
  if (w.status === "rejected") return { text: "—", failed: false, muted: true };
  if (!h) return { text: w.status === "scheduled" ? "Queued for Zoho Meeting" : "—", failed: false, muted: true };
  const retrying = h.error && h.attempts > 0 ? ` (retrying: ${h.error})` : "";
  if (h.action === "create") {
    if (h.status === "sent") return { text: "On Zoho Meeting", failed: false, muted: false };
    if (h.status === "failed") return { text: `Not sent to Zoho: ${h.error ?? "unknown error"}`, failed: true, muted: false };
    if (h.status === "disabled") return { text: "Not sent to Zoho (cancelled first)", failed: false, muted: true };
    return { text: `Sending to Zoho…${retrying}`, failed: false, muted: true };
  }
  if (h.status === "sent") return { text: "Cancelled on Zoho Meeting", failed: false, muted: true };
  if (h.status === "failed") return { text: `Not cancelled on Zoho: ${h.error ?? "unknown error"}`, failed: true, muted: false };
  if (h.status === "disabled") return { text: "Was never on Zoho", failed: false, muted: true };
  return { text: `Cancelling on Zoho…${retrying}`, failed: false, muted: true };
}
export type LmsWebinarSignup = { student_name: string; pgs_code: string | null; registered_at: string; attended: boolean };

/** What a webinar's chip says, taking time into account (an approved one that has ended is "Ended"). */
export function webinarState(w: Pick<LmsWebinar, "status" | "over">): { label: string; chip: string } {
  if (w.status === "pending_approval") return { label: "Waiting for approval", chip: "review-waiting" };
  if (w.status === "rejected") return { label: "Not approved", chip: "review-changes_requested" };
  if (w.status === "cancelled") return { label: "Cancelled", chip: "muted" };
  if (w.over) return { label: "Ended", chip: "muted" };
  return { label: "Approved", chip: "ok" };
}

/** A datetime-local value ("2026-12-05T15:30") read as India time, as an ISO string with its offset. */
export function istInputToIso(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+05:30` : null;
}

/** An ISO time as the datetime-local value in India time. */
export function isoToIstInput(iso: string): string {
  const ist = new Date(new Date(iso).getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 16);
}
