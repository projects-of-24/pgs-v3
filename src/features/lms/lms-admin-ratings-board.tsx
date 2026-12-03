"use client";

/**
 * Admin Ratings and reviews, as OAS Admin → Ratings and reviews (ReviewsAdminPage): tiles,
 * Approvals (everything / ratings / replies waiting, oldest first, Approve or Reject with a reason),
 * Courses and badges (each course's rating and spread; badges and Force on wait, "—"), Reviews
 * (search, status, course, teacher, rating; keep or hide a reported one, hide a live one, show a
 * hidden one again) and Badge rules (waits). 20 a page. In the PGS look.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { LmsRating } from "@/features/lms/lms-community";
import type {
  LmsAdminRatingBoardFilters,
  LmsAdminRatingCounts,
  LmsAdminRatingCourse,
  LmsAdminRatingFilters,
  LmsPagedRows,
  LmsRatingQueuePageItem
} from "@/features/lms/lms-community-data";
import { lmsAskReason } from "@/features/lms/lms-dialog";
import { LmsPager } from "@/features/lms/lms-my-students";
import { lastActive } from "@/features/lms/lms-people-list";
import { LmsStars } from "@/features/lms/lms-ratings-board";
import { teachApi } from "@/features/lms/lms-teach-client";

const STATUS: Record<string, [string, string]> = {
  pending: ["Waiting for approval", "warn"],
  approved: ["Live", "ok"],
  rejected: ["Rejected", "muted"],
  hidden: ["Hidden", "bad"]
};
const BADGES = ["Bestseller", "Hot & rising", "Highest rated", "New"];
const GAP = "Comes later";
const ratingsText = (n: number) => `${n} rating${n === 1 ? "" : "s"}`;

type Props = {
  counts: LmsAdminRatingCounts;
  options: LmsAdminRatingFilters;
  filters: LmsAdminRatingBoardFilters;
  queue: LmsPagedRows<LmsRatingQueuePageItem> | null;
  courses: LmsPagedRows<LmsAdminRatingCourse> | null;
  reviews: LmsPagedRows<LmsRating> | null;
};

function useUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const hrefWith = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(search.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const go = (changes: Record<string, string | null>) => router.replace(hrefWith({ page: null, ...changes }), { scroll: false });
  return { router, hrefWith, go };
}

/** Search box that updates ?q= after a short pause. */
function SearchBox({ value, placeholder, label }: { value: string; placeholder: string; label: string }) {
  const { go } = useUrl();
  const [text, setText] = useState(value);
  const first = useRef(true);
  const id = useId();
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => go({ q: text.trim() || null }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text starts a search
  }, [text]);
  return (
    <>
      <label htmlFor={id} className="ops:sr-only">
        {label}
      </label>
      <input id={id} className="ops-lms-input ops-lms-ds-search" type="search" maxLength={100} placeholder={placeholder} value={text} onChange={(event) => setText(event.target.value)} />
    </>
  );
}

export function LmsAdminRatingsBoard({ counts: c, options, filters, queue, courses, reviews }: Props) {
  const { go, hrefWith } = useUrl();
  const waiting = c.waiting_ratings + c.waiting_replies;
  const tabs: [LmsAdminRatingBoardFilters["tab"], string][] = [
    ["approvals", "Approvals"],
    ["courses", "Courses and badges"],
    ["reviews", `Reviews${c.reported > 0 ? ` (${c.reported} reported)` : ""}`]
  ];
  const pager = (data: LmsPagedRows<unknown> | null, label: string) =>
    data && data.total > 0 ? <LmsPager total={data.total} page={data.page} href={(n) => hrefWith({ page: n > 1 ? String(n) : null })} label={label} /> : null;

  return (
    <div className="ops-lms ops-lms-ra">
      <div role="region" className="ops-lms-tiles ops-lms-cm-tiles" aria-label="Reviews at a glance">
        <div className="ops-lms-tile">
          <strong className="ops-lms-tile-n">{c.average ?? "—"}</strong>
          <span>Platform rating</span>
          <small>{c.count} live reviews</small>
        </div>
        <div className={`ops-lms-tile${waiting ? " is-hot" : ""}`}>
          <strong className="ops-lms-tile-n">{waiting}</strong>
          <span>Waiting for approval</span>
        </div>
        <div className={`ops-lms-tile${c.reported ? " is-hot" : ""}`}>
          <strong className="ops-lms-tile-n">{c.reported}</strong>
          <span>Reported</span>
        </div>
        <div className="ops-lms-tile">
          <strong className="ops-lms-tile-n">{c.hidden}</strong>
          <span>Hidden</span>
        </div>
        <div className="ops-lms-tile">
          <strong className="ops-lms-tile-n">{c.no_reply}</strong>
          <span>No teacher reply</span>
        </div>
      </div>

      <div className="ops-lms-ds-views" role="group" aria-label="Section">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`ops-lms-ds-view${filters.tab === key ? " is-on" : ""}`}
            aria-pressed={filters.tab === key}
            onClick={() => go({ tab: key === "approvals" ? null : key, kind: null, filter: null, q: null, course: null, teacher: null, rating: null })}
          >
            {label}
          </button>
        ))}
        <button type="button" className="ops-lms-ds-view" disabled title={GAP}>
          Badge rules
        </button>
      </div>

      {filters.tab === "approvals" && queue ? (
        <div role="region" aria-label="Approvals" className="ops-lms-ra-section">
          <div className="ops-lms-ra-tools">
            <div className="ops-lms-ds-views" role="group" aria-label="Show">
              {(
                [
                  ["all", `Everything (${waiting})`],
                  ["ratings", `Reviews (${c.waiting_ratings})`],
                  ["replies", `Review replies (${c.waiting_replies})`]
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`ops-lms-ds-view${filters.kind === key ? " is-on" : ""}`}
                  aria-pressed={filters.kind === key}
                  onClick={() => go({ kind: key === "all" ? null : key })}
                >
                  {label}
                </button>
              ))}
              {["Comments", "Comment replies"].map((label) => (
                <button key={label} type="button" className="ops-lms-ds-view" disabled title={GAP}>
                  {label} (—)
                </button>
              ))}
            </div>
            <CourseSelect options={options} value={filters.course} />
          </div>
          <p className="ops-lms-muted ops-lms-ra-note">Oldest first. Each one leaves this list once you decide.</p>
          {queue.rows.length === 0 ? (
            <p className="ops-lms-ds-empty">All clear. New reviews and replies land here before they go live.</p>
          ) : (
            <div className="ops-lms-ds-list">
              {queue.rows.map((item) => (
                <ReviewCard key={`${item.kind}:${item.kind === "reply" ? item.reply_id : item.id}`} review={item} hideReply={item.kind === "reply"}>
                  {item.kind === "reply" ? (
                    <div className="ops-lms-rv-reply">
                      <b>{item.creator_name}&apos;s reply, waiting:</b> {item.reply_text}
                    </div>
                  ) : null}
                  <Decide item={item} />
                </ReviewCard>
              ))}
            </div>
          )}
          {pager(queue, "Approvals pages")}
        </div>
      ) : null}

      {filters.tab === "courses" && courses ? (
        <div role="region" aria-label="Courses and badges" className="ops-lms-ra-section">
          <div className="ops-lms-ds-filters">
            <SearchBox value={filters.q} placeholder="Search course or teacher" label="Search course or teacher" />
          </div>
          {courses.rows.length === 0 ? (
            <p className="ops-lms-ds-empty">No courses match.</p>
          ) : (
            <div className="ops-lms-table-wrap ops-lms-st-box" role="region" aria-label="Courses list" tabIndex={0}>
              <table className="ops-lms-table ops-lms-ra-table" aria-label="Courses and badges">
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Rating</th>
                    <th scope="col">Spread</th>
                    {BADGES.map((b) => (
                      <th key={b} scope="col">
                        {b}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {courses.rows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">
                        <b>{row.title}</b>
                        <small className="ops-lms-people-email">{[row.teacher_name, row.category_name, `${row.students} students`].filter(Boolean).join(" · ")}</small>
                        <span className="ops-lms-ra-links">
                          {row.reported > 0 ? (
                            <button type="button" className="ops-lms-icon-btn" onClick={() => go({ tab: "reviews", course: row.id, filter: "reported", q: null })}>
                              {row.reported} reported →
                            </button>
                          ) : null}
                          <button type="button" className="ops-lms-icon-btn" aria-label={`Reviews of ${row.title}`} onClick={() => go({ tab: "reviews", course: row.id, filter: "all", q: null })}>
                            Reviews →
                          </button>
                        </span>
                      </th>
                      <td>
                        <b className="ops-lms-ra-avg">{row.stats.average ?? "—"}</b>
                        <LmsStars value={row.stats.average} small />
                        <small className="ops-lms-people-email">{ratingsText(row.stats.count)}</small>
                      </td>
                      <td>
                        <ul className="ops-lms-ra-spread" aria-label={`Ratings of ${row.title} by stars`}>
                          {(["5", "4", "3", "2", "1"] as const).map((n) => {
                            const count = row.stats.spread?.[n] ?? 0;
                            const share = row.stats.count ? Math.round((count / row.stats.count) * 100) : 0;
                            return (
                              <li key={n}>
                                <span>{n}</span>
                                <span className="ops-lms-progress-track" aria-hidden="true">
                                  <span style={{ width: `${share}%` }} />
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </td>
                      {BADGES.map((b) => (
                        <td key={b} title={GAP}>
                          <span className="ops-lms-muted">—</span>
                          <button type="button" className="ops-lms-icon-btn ops-lms-ra-force" disabled aria-label={`Force on: ${b} for ${row.title}`}>
                            Force on
                          </button>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pager(courses, "Courses pages")}
        </div>
      ) : null}

      {filters.tab === "reviews" && reviews ? (
        <div role="region" aria-label="Reviews" className="ops-lms-ra-section">
          <div className="ops-lms-ds-filters">
            <SearchBox value={filters.q} placeholder="Search review, student, course" label="Search reviews" />
            <Select
              label="Status"
              param="filter"
              value={filters.filter}
              options={[
                ["reported", `Reported (${c.reported})`],
                ["all", "All reviews"],
                ["live", "Live"],
                ["pending", "Waiting for approval"],
                ["hidden", "Hidden"],
                ["rejected", "Rejected"]
              ]}
            />
            <CourseSelect options={options} value={filters.course} />
            <Select label="Teacher" param="teacher" value={filters.teacher ?? ""} options={[["", "All teachers"], ...options.teachers.map((t): [string, string] => [t.id, t.name])]} />
            <Select
              label="Rating"
              param="rating"
              value={filters.rating ? String(filters.rating) : ""}
              options={[["", "Any rating"], ...[5, 4, 3, 2, 1].map((n): [string, string] => [String(n), `${n} stars`])]}
            />
          </div>
          {reviews.rows.length === 0 ? (
            <p className="ops-lms-ds-empty">No reviews here.</p>
          ) : (
            <div className="ops-lms-ds-list">
              {reviews.rows.map((r) => (
                <ReviewCard key={r.id} review={r} highlight={r.reported}>
                  {r.reported_at ? (
                    <p className="ops-lms-muted ops-lms-ra-note">
                      Reported by {r.creator_name}: “{r.report_reason}” · {lastActive(r.reported_at).toLowerCase()}
                      {r.report_decided_at ? ` · decided ${lastActive(r.report_decided_at).toLowerCase()}` : ""}
                    </p>
                  ) : null}
                  <Moderate review={r} />
                </ReviewCard>
              ))}
            </div>
          )}
          {pager(reviews, "Reviews pages")}
        </div>
      ) : null}
    </div>
  );
}

function Select({ label, param, value, options }: { label: string; param: string; value: string; options: [string, string][] }) {
  const { go } = useUrl();
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="ops:sr-only">
        {label}
      </label>
      <select id={id} className="ops-lms-select" value={value} onChange={(event) => go({ [param]: event.target.value || null })}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </>
  );
}

function CourseSelect({ options, value }: { options: LmsAdminRatingFilters; value: string | null }) {
  return <Select label="Course" param="course" value={value ?? ""} options={[["", "All courses"], ...options.courses.map((x): [string, string] => [x.id, x.title])]} />;
}

function ReviewCard({ review: r, highlight = false, hideReply = false, children }: { review: LmsRating; highlight?: boolean; hideReply?: boolean; children?: ReactNode }) {
  const [label, tone] = STATUS[r.status] ?? [r.status, "muted"];
  const reply = !hideReply ? r.reply : null;
  return (
    <article className={`ops-lms-card ops-lms-rv-review${highlight ? " is-hot" : ""}`} aria-label={`Review by ${r.student_name} of ${r.course_title}`}>
      <div className="ops-lms-rv-review-head">
        <p className="ops-lms-rv-who">
          <LmsStars value={r.rating} small /> <b>{r.student_name}</b>
          <span className="ops-lms-muted"> ✓ Verified student</span>
          <span className="ops-lms-muted">
            {" "}
            · {r.course_title} · teacher {r.creator_name} · {lastActive(r.created_at).toLowerCase()}
          </span>
        </p>
        <span className="ops-lms-st-chips">
          {r.reported ? <span className="ops-lms-chip ops-lms-chip--warn">Reported</span> : null}
          <span className={`ops-lms-chip ops-lms-chip--${tone}`}>{label}</span>
        </span>
      </div>
      {r.review ? <p className="ops-lms-ds-text">{r.review}</p> : <p className="ops-lms-muted">No written review.</p>}
      {r.status === "rejected" && r.rejection_reason ? <p className="ops-lms-muted">Rejected: {r.rejection_reason}</p> : null}
      {reply ? (
        <div className="ops-lms-rv-reply">
          <b>{r.creator_name} replied:</b> {reply.reply}{" "}
          <span className={`ops-lms-chip ops-lms-chip--${(STATUS[reply.status] ?? STATUS.pending)[1]}`}>{(STATUS[reply.status] ?? STATUS.pending)[0]}</span>
        </div>
      ) : null}
      {children}
    </article>
  );
}

function useAction() {
  const { router } = useUrl();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function post(url: string, body: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    const result = await teachApi(url, "POST", body);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    router.refresh();
  }
  const errorLine = error ? (
    <p className="ops-lms-error" role="alert">
      {error}
    </p>
  ) : null;
  return { busy, post, errorLine };
}

function Decide({ item }: { item: LmsRatingQueuePageItem }) {
  const { busy, post, errorLine } = useAction();
  const reply = item.kind === "reply";
  const id = reply ? item.reply_id : item.id;
  if (reply && item.own) return <p className="ops-lms-muted">Your own reply: someone else approves it.</p>;
  return (
    <>
      <div className="ops-lms-ra-actions">
        <span className="ops-lms-muted">
          {reply ? "Teacher's reply" : "Review"} · waiting {lastActive(item.waiting_since).toLowerCase()}
        </span>
        <button
          type="button"
          className="ops-lms-btn ops-lms-btn--ghost"
          disabled={busy}
          onClick={async () => {
            const reason = await lmsAskReason({
              title: reply ? "Reject this reply?" : "Reject this review?",
              text: reply ? "It won't go live. The teacher sees the reason and can edit it." : "It won't go live. The student sees the reason.",
              label: "Reason",
              min: 5,
              confirm: "Reject",
              danger: true
            });
            if (reason !== null) void post(`/api/lms/admin/ratings/${id}/reject`, { kind: item.kind, reason });
          }}
        >
          Reject
        </button>
        <button type="button" className="ops-lms-btn" disabled={busy} onClick={() => void post(`/api/lms/admin/ratings/${id}/approve`, { kind: item.kind })}>
          Approve
        </button>
      </div>
      {errorLine}
    </>
  );
}

function Moderate({ review: r }: { review: LmsRating }) {
  const { busy, post, errorLine } = useAction();
  if (r.reported) {
    return (
      <>
        <div className="ops-lms-ra-actions">
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy} onClick={() => void post(`/api/lms/admin/ratings/${r.id}/keep`)}>
            Keep it
          </button>
          <button type="button" className="ops-lms-btn ops-lms-btn--danger" disabled={busy} onClick={() => void post(`/api/lms/admin/ratings/${r.id}/hide`)}>
            Hide review
          </button>
        </div>
        {errorLine}
      </>
    );
  }
  if (r.status !== "approved" && r.status !== "hidden") return null;
  return (
    <>
      <div className="ops-lms-ra-actions">
        {r.status === "approved" ? (
          <button type="button" className="ops-lms-btn ops-lms-btn--danger" disabled={busy} onClick={() => void post(`/api/lms/admin/ratings/${r.id}/hide`)}>
            Hide review
          </button>
        ) : (
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy} onClick={() => void post(`/api/lms/admin/ratings/${r.id}/show`)}>
            Show it again
          </button>
        )}
      </div>
      {errorLine}
    </>
  );
}
