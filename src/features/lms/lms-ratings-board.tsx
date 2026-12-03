"use client";

/**
 * Ratings and reviews, as OAS Creator Studio → Ratings and reviews (ReviewsPage): course cards
 * (All courses and each course), the picked course's rating with its stars spread, What needs
 * you, Badges, and the reviews 20 a page with view, search, reply status and sort; each review
 * can be replied to (the LMS team approves the reply). In the PGS look.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { LmsRating, LmsReplyStatus } from "@/features/lms/lms-community";
import type { LmsRatingBoardFilters, LmsRatingBoardOverview, LmsRatingCardStats } from "@/features/lms/lms-community-data";
import { LmsPager } from "@/features/lms/lms-my-students";
import { lastActive } from "@/features/lms/lms-people-list";
import { teachApi } from "@/features/lms/lms-teach-client";

const REPLY: Record<LmsReplyStatus, [string, string]> = {
  pending: ["Waiting for approval", "warn"],
  approved: ["Live", "ok"],
  rejected: ["Not approved", "bad"]
};
const ratings = (n: number) => `${n} rating${n === 1 ? "" : "s"}`;

export function LmsStars({ value, small = false }: { value: number | null; small?: boolean }) {
  const n = Math.round(Number(value) || 0);
  return (
    <span className={`ops-lms-rv-stars${small ? " is-small" : ""}`} role="img" aria-label={value == null ? "No rating yet" : `${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= n ? "is-on" : undefined} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  );
}

function CourseCard({ title, stats, note, on, onPick }: { title: string; stats: LmsRatingCardStats; note: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`ops-lms-rv-card${on ? " is-on" : ""}`} aria-pressed={on} onClick={onPick}>
      <span className="ops-lms-rv-card-title">{title}</span>
      <span className="ops-lms-rv-card-rating">
        <b>{stats.average ?? "—"}</b> <LmsStars value={stats.average} small />
      </span>
      <small>{note}</small>
    </button>
  );
}

export function LmsRatingsBoard({
  overview,
  reviews,
  filters
}: {
  overview: LmsRatingBoardOverview;
  reviews: { total: number; page: number; rows: LmsRating[] };
  filters: LmsRatingBoardFilters;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [find, setFind] = useState("");
  const [text, setText] = useState(filters.q);
  const first = useRef(true);
  const ids = { find: useId(), q: useId(), reply: useId(), sort: useId() };

  const hrefWith = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(search.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const setFilter = (key: string, value: string | null) => router.replace(hrefWith({ [key]: value || null, page: null }), { scroll: false });

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => setFilter("q", text.trim()), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text starts a search
  }, [text]);

  const courses = overview.courses.filter((c) => c.title.toLowerCase().includes(find.trim().toLowerCase()));
  const pickedCourse = filters.course ? overview.courses.find((c) => c.id === filters.course) : undefined;
  const picked: LmsRatingCardStats | undefined = filters.course ? pickedCourse : overview.all;
  const attention = overview.needs.no_reply + overview.needs.low;

  return (
    <div className="ops-lms ops-lms-rv">
      <div className="ops-lms-rv-find">
        <label htmlFor={ids.find} className="ops:sr-only">
          Search your courses
        </label>
        <input id={ids.find} className="ops-lms-input" type="search" placeholder="Search your courses" value={find} onChange={(event) => setFind(event.target.value)} />
        <span className="ops-lms-muted">
          {overview.courses.length} course{overview.courses.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="ops-lms-rv-cards" role="group" aria-label="Courses">
        <CourseCard
          title="All courses"
          stats={overview.all}
          note={`${ratings(overview.all.count)} · ${overview.all.to_reply} to reply`}
          on={filters.course === null}
          onPick={() => setFilter("course", null)}
        />
        {courses.map((c) => (
          <CourseCard key={c.id} title={c.title} stats={c} note={ratings(c.count)} on={filters.course === c.id} onPick={() => setFilter("course", c.id)} />
        ))}
      </div>

      <div className="ops-lms-rv-layout">
        <aside className="ops-lms-rv-side">
          <div role="region" className="ops-lms-card" aria-label="Rating">
            <p className="ops-lms-muted ops-lms-rv-for">{pickedCourse?.title ?? "All your courses"}</p>
            <p className="ops-lms-rv-big">
              <b>{picked?.average ?? "—"}</b> <span className="ops-lms-muted">out of 5</span>
            </p>
            <LmsStars value={picked?.average ?? null} />
            <p className="ops-lms-muted ops-lms-rv-for">
              {ratings(picked?.count ?? 0)} · {picked?.last_30_days ?? 0} in the last 30 days
            </p>
            <ul className="ops-lms-rv-spread" aria-label="Ratings by stars">
              {(["5", "4", "3", "2", "1"] as const).map((n) => {
                const count = picked?.spread?.[n] ?? 0;
                const share = picked?.count ? Math.round((count / picked.count) * 100) : 0;
                return (
                  <li key={n}>
                    <span>{n} star</span>
                    <span className="ops-lms-progress-track" aria-hidden="true">
                      <span style={{ width: `${share}%` }} />
                    </span>
                    <span className="ops-lms-muted">{count}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div role="region" className="ops-lms-card" aria-labelledby="lms-rv-needs">
            <h2 id="lms-rv-needs">What needs you</h2>
            <ul className="ops-lms-rv-needs">
              <li>{overview.needs.no_reply} reviews without a reply</li>
              <li>{overview.needs.low} at 3★ or lower</li>
              <li>{overview.needs.hidden} hidden by the LMS team</li>
            </ul>
          </div>
          <div role="region" className="ops-lms-card" aria-labelledby="lms-rv-badges">
            <h2 id="lms-rv-badges">Badges</h2>
            <p className="ops-lms-muted">Bestseller, Hot &amp; rising, Highest rated and New come later.</p>
          </div>
        </aside>

        <div className="ops-lms-rv-main">
          <div className="ops-lms-ds-views" role="group" aria-label="View">
            <span className="ops-lms-muted">View</span>
            {(
              [
                ["all", "All reviews"],
                ["attention", `Needs attention (${attention})`]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`ops-lms-ds-view${filters.view === key ? " is-on" : ""}`}
                aria-pressed={filters.view === key}
                onClick={() => setFilter("view", key === "all" ? null : key)}
              >
                {label}
              </button>
            ))}
            <button type="button" className="ops-lms-ds-view" disabled title="Comments come later">
              Comments (—)
            </button>
          </div>
          <div className="ops-lms-ds-filters" role="search" aria-label="Find reviews">
            <label htmlFor={ids.q} className="ops:sr-only">
              Search reviews or students
            </label>
            <input
              id={ids.q}
              className="ops-lms-input ops-lms-ds-search"
              type="search"
              maxLength={100}
              placeholder="Search reviews or students"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <label htmlFor={ids.reply} className="ops:sr-only">
              Reply
            </label>
            <select id={ids.reply} className="ops-lms-select" value={filters.reply} onChange={(event) => setFilter("reply", event.target.value === "any" ? null : event.target.value)}>
              <option value="any">Any status</option>
              <option value="not_replied">Not replied</option>
              <option value="replied">Replied</option>
            </select>
            <label htmlFor={ids.sort} className="ops:sr-only">
              Sort
            </label>
            <select id={ids.sort} className="ops-lms-select" value={filters.sort} onChange={(event) => setFilter("sort", event.target.value === "newest" ? null : event.target.value)}>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="lowest">Lowest rating</option>
              <option value="highest">Highest rating</option>
            </select>
          </div>

          {reviews.rows.length === 0 ? (
            <p className="ops-lms-ds-empty">No reviews here yet.</p>
          ) : (
            <div className="ops-lms-ds-list" role="region" aria-label="Reviews">
              {reviews.rows.map((r) => (
                <Review key={`${r.id}:${r.reply?.updated_at ?? ""}`} review={r} />
              ))}
            </div>
          )}
          {reviews.total > 0 ? <LmsPager total={reviews.total} page={reviews.page} href={(n) => hrefWith({ page: n > 1 ? String(n) : null })} label="Reviews pages" /> : null}
        </div>
      </div>
    </div>
  );
}

function Review({ review: r }: { review: LmsRating }) {
  const router = useRouter();
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const reply = r.reply;
  const live = r.status === "approved";

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return setError("Write your reply first.");
    setBusy(true);
    setError(null);
    const result = await teachApi(`/api/lms/teach/ratings/${r.id}/reply`, "POST", { reply: text });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setReplying(false);
    router.refresh();
  }

  return (
    <article className="ops-lms-card ops-lms-rv-review" aria-label={`Review by ${r.student_name}`}>
      <div className="ops-lms-rv-review-head">
        <p className="ops-lms-rv-who">
          <LmsStars value={r.rating} small /> <b>{r.student_name}</b>
          <span className="ops-lms-muted"> ✓ Verified student</span>
          <span className="ops-lms-muted">
            {" "}
            · {r.course_title} · {lastActive(r.created_at)}
          </span>
        </p>
        <span className="ops-lms-st-chips">
          {r.status === "hidden" ? <span className="ops-lms-chip ops-lms-chip--bad">Hidden by the LMS team</span> : null}
          {live ? <span className={`ops-lms-chip ops-lms-chip--${reply ? "ok" : "warn"}`}>{reply ? "Replied" : "Not replied"}</span> : null}
        </span>
      </div>
      {r.review ? <p className="ops-lms-ds-text">{r.review}</p> : <p className="ops-lms-muted">No written review.</p>}
      {reply ? (
        <div className="ops-lms-rv-reply">
          <p className="ops-lms-ds-who">
            <b>Your reply</b> <span className={`ops-lms-chip ops-lms-chip--${REPLY[reply.status][1]}`}>{REPLY[reply.status][0]}</span>
            <span className="ops-lms-muted"> · {lastActive(reply.updated_at)}</span>
          </p>
          <p className="ops-lms-ds-text">{reply.reply}</p>
          {reply.status === "rejected" && reply.rejection_reason ? <p className="ops-lms-muted">LMS team: {reply.rejection_reason}</p> : null}
        </div>
      ) : null}
      {error ? (
        <p className="ops-lms-status ops-lms-status--error" role="alert">
          {error}
        </p>
      ) : null}
      {replying ? (
        <form className="ops-lms-rv-form" onSubmit={save} noValidate>
          <label htmlFor={fieldId}>Your reply (the LMS team approves it before it goes live)</label>
          <textarea id={fieldId} className="ops-lms-input ops-lms-textarea" rows={3} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} />
          <span className="ops-lms-actions">
            <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => setReplying(false)}>
              Cancel
            </button>
            <button type="submit" className="ops-lms-btn" disabled={busy || !text.trim()}>
              {busy ? "Sending…" : "Send for approval"}
            </button>
          </span>
        </form>
      ) : live ? (
        <span className="ops-lms-actions">
          <button
            type="button"
            className="ops-lms-btn ops-lms-btn--ghost"
            onClick={() => {
              setText(reply?.reply ?? "");
              setReplying(true);
            }}
          >
            {reply ? "Edit reply" : "Reply"}
          </button>
        </span>
      ) : null}
    </article>
  );
}
