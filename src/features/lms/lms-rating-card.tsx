import type { ReactNode } from "react";
import { RATING_STATUS, REPLY_STATUS, stars, type LmsRating } from "@/features/lms/lms-community";
import { lmsDate } from "@/features/lms/lms-format";

/** One rating: stars, learner, course, the review, report and the creator's reply. */
export function LmsRatingCard({ rating, side, actions, replyActions }: { rating: LmsRating; side: "teach" | "admin"; actions?: ReactNode; replyActions?: ReactNode }) {
  const status = RATING_STATUS[rating.status];
  return (
    <li className="ops-lms-rating">
      <div className="ops-lms-rating-head">
        <span className="ops-lms-stars" role="img" aria-label={`${rating.rating} out of 5 stars`}>
          {stars(rating.rating)}
        </span>
        <strong>{rating.student_name}</strong>
        <small className="ops-lms-hint">
          {rating.course_title}
          {side === "admin" ? ` · ${rating.creator_name}` : ""} · {lmsDate(rating.created_at)}
        </small>
        <span className="ops-lms-rating-chips">
          {side === "admin" || rating.status !== "approved" ? <span className={`ops-lms-chip ops-lms-chip--${status.chip}`}>{status.label}</span> : null}
          {rating.reported ? <span className="ops-lms-chip ops-lms-chip--priority-high">Reported</span> : null}
          {rating.reported_at && rating.report_decided_at && rating.status === "approved" ? <span className="ops-lms-chip ops-lms-chip--muted">Report closed: kept</span> : null}
        </span>
      </div>
      {rating.review ? <p className="ops-lms-rating-text">{rating.review}</p> : <p className="ops-lms-muted">No written review.</p>}
      {rating.rejection_reason ? <p className="ops-lms-hint">Rejected: {rating.rejection_reason}</p> : null}
      {rating.report_reason && rating.reported_at ? (
        <p className="ops-lms-hint">
          {side === "teach" ? "You reported it" : "Creator reported it"}: {rating.report_reason}
        </p>
      ) : null}
      {rating.reply ? (
        <div className="ops-lms-rating-reply">
          <small>
            {side === "teach" ? "Your reply" : `Reply from ${rating.creator_name}`} ·{" "}
            <span className={`ops-lms-chip ops-lms-chip--${REPLY_STATUS[rating.reply.status].chip}`}>{REPLY_STATUS[rating.reply.status].label}</span>
          </small>
          <p>{rating.reply.reply}</p>
          {rating.reply.rejection_reason ? <p className="ops-lms-hint">Rejected: {rating.reply.rejection_reason}</p> : null}
          {replyActions}
        </div>
      ) : null}
      {actions ? <div className="ops-lms-rating-actions">{actions}</div> : null}
    </li>
  );
}
