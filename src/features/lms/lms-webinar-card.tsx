import Link from "next/link";
import type { ReactNode } from "react";
import { webinarState, webinarZohoState, type LmsWebinar, type LmsWebinarSignup } from "@/features/lms/lms-community";
import { lmsDate, lmsDateTime } from "@/features/lms/lms-format";

/** One webinar: when, how long, seats, sign-ups, decision and the actions the page allows. */
export function LmsWebinarCard({
  webinar,
  side,
  base,
  actions,
  signups
}: {
  webinar: LmsWebinar;
  side: "teach" | "admin";
  base: string;
  actions?: ReactNode;
  signups?: LmsWebinarSignup[] | null;
}) {
  const state = webinarState(webinar);
  const zoho = webinarZohoState(webinar);
  const open = Boolean(signups);
  return (
    <li className="ops-lms-webinar">
      <div className="ops-lms-webinar-head">
        <div>
          <h3>{webinar.title}</h3>
          <small className="ops-lms-hint">
            {webinar.starts_on_approval && webinar.status === "pending_approval"
              ? "Starts as soon as it's approved"
              : `${lmsDateTime(webinar.scheduled_at)} (India time)`}{" "}
            · {webinar.duration_mins} min
            {side === "admin" ? ` · ${webinar.creator_name}` : ""}
            {webinar.course_title ? ` · ${webinar.course_title}` : ""}
          </small>
        </div>
        <span className={`ops-lms-chip ops-lms-chip--${state.chip}`}>{state.label}</span>
      </div>
      {webinar.description ? <p className="ops-lms-webinar-text">{webinar.description}</p> : null}
      <dl className="ops-lms-webinar-facts">
        <div>
          <dt>Seats</dt>
          <dd>{webinar.max_seats ?? "—"}</dd>
        </div>
        <div>
          <dt>Signed up</dt>
          <dd>{webinar.registered}</dd>
        </div>
        <div>
          <dt>Zoho Meeting</dt>
          <dd>{zoho.muted ? <span className="ops-lms-muted">{zoho.text}</span> : zoho.text}</dd>
        </div>
      </dl>
      {webinar.status === "rejected" && webinar.decision_reason ? (
        <p className="ops-lms-note" role="note">
          Not approved{webinar.reviewed_name ? ` by ${webinar.reviewed_name}` : ""}: {webinar.decision_reason}
        </p>
      ) : null}
      {webinar.status === "cancelled" ? (
        <p className="ops-lms-hint">
          Cancelled {lmsDate(webinar.cancelled_at)}
          {webinar.cancel_reason ? `: ${webinar.cancel_reason}` : ""}
        </p>
      ) : null}
      <div className="ops-lms-rating-actions">
        {webinar.registered > 0 ? (
          <Link className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }} href={open ? base : `${base}${base.includes("?") ? "&" : "?"}signups=${webinar.id}`} scroll={false}>
            {open ? "Hide sign-ups" : `Who signed up (${webinar.registered})`}
          </Link>
        ) : null}
        {actions}
      </div>
      {signups ? (
        <div className="ops-lms-table-wrap">
          <table className="ops-lms-table" aria-label={`Sign-ups for ${webinar.title}`}>
            <thead>
              <tr>
                <th scope="col">Learner</th>
                <th scope="col">PGS code</th>
                <th scope="col">Signed up</th>
              </tr>
            </thead>
            <tbody>
              {signups.map((row, index) => (
                <tr key={`${row.pgs_code ?? ""}-${index}`}>
                  <td>{row.student_name}</td>
                  <td>{row.pgs_code ?? "—"}</td>
                  <td>{lmsDateTime(row.registered_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </li>
  );
}
