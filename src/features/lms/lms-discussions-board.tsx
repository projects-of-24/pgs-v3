"use client";

/**
 * Discussions, as OAS Creator Studio → Discussions (DiscussionsPage): tiles that pick what the list
 * shows, Overall / By course / By lesson / By student views (a box per course, lesson or student,
 * "Only this" keeps one), filters, and each question with its replies and a reply box. 20 a page.
 * The filters live in the address, so a page can be shared or reloaded as it is.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DISCUSSION_STATUS, type LmsBoardQuestion, type LmsDiscussionBoard } from "@/features/lms/lms-community";
import type { LmsDiscussionOverview } from "@/features/lms/lms-community-data";
import { teachApi } from "@/features/lms/lms-teach-client";

export type LmsBoardFilters = {
  status: string;
  course: string;
  student: string;
  q: string;
  sort: string;
  view: "overall" | "course" | "lesson" | "student";
};

const PAGE = 20;
const START: LmsBoardFilters = { status: "waiting", course: "", student: "", q: "", sort: "newest", view: "overall" };
const VIEWS: [LmsBoardFilters["view"], string][] = [
  ["overall", "Overall"],
  ["course", "By course"],
  ["lesson", "By lesson"],
  ["student", "By student"]
];

/** "5 minutes ago", "Yesterday", or the date. */
function ago(value: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function LmsDiscussionsBoard({ overview, board, filters }: { overview: LmsDiscussionOverview; board: LmsDiscussionBoard; filters: LmsBoardFilters }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(filters.q);
  const [note, setNote] = useState("");
  const first = useRef(true);
  const ids = { q: useId(), status: useId(), course: useId(), student: useId(), sort: useId() };

  const href = (next: LmsBoardFilters, page = 1) => {
    const params = new URLSearchParams();
    if (next.status !== START.status) params.set("status", next.status);
    if (next.course) params.set("course", next.course);
    if (next.student) params.set("student", next.student);
    if (next.q) params.set("q", next.q);
    if (next.sort !== START.sort) params.set("sort", next.sort);
    if (next.view !== "overall") params.set("view", next.view);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const go = (change: Partial<LmsBoardFilters>) => router.replace(href({ ...filters, ...change }), { scroll: false });

  // Search as you type (as OAS).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => {
      if (text.trim() !== filters.q) go({ q: text.trim().slice(0, 100) });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the typed text changes
  }, [text]);

  const tiles: { key: string; n: number; label: string; on: boolean; pick: Partial<LmsBoardFilters> }[] = [
    { key: "all", n: overview.all, label: "All questions", on: filters.view === "overall" && filters.status === "any", pick: { view: "overall", status: "any" } },
    { key: "waiting", n: overview.waiting, label: "Waiting for you", on: filters.view === "overall" && filters.status === "waiting", pick: { view: "overall", status: "waiting" } },
    { key: "answered", n: overview.answered, label: "Answered", on: filters.view === "overall" && filters.status === "answered", pick: { view: "overall", status: "answered" } },
    { key: "courses", n: overview.courses_count, label: "Courses with questions", on: filters.view === "course", pick: { view: "course" } },
    { key: "students", n: overview.students_count, label: "Students asking", on: filters.view === "student", pick: { view: "student" } }
  ];
  const grouped = filters.view !== "overall" && board.rows.every((row) => row.group);
  const pages = Math.max(1, Math.ceil(board.total / PAGE));

  return (
    <div className="ops-lms ops-lms-ds">
      <div className="ops-lms-ds-tiles" role="group" aria-label="Questions at a glance">
        {tiles.map((tile) => (
          <button key={tile.key} type="button" className={tile.on ? "ops-lms-ds-tile is-on" : "ops-lms-ds-tile"} aria-pressed={tile.on} onClick={() => go(tile.pick)}>
            <strong>{tile.n}</strong>
            <span>{tile.label}</span>
          </button>
        ))}
      </div>

      <div className="ops-lms-ds-views" role="group" aria-label="View">
        <span className="ops-lms-muted">View</span>
        {VIEWS.map(([key, label]) => (
          <button key={key} type="button" className={filters.view === key ? "ops-lms-ds-view is-on" : "ops-lms-ds-view"} aria-pressed={filters.view === key} onClick={() => go({ view: key })}>
            {label}
          </button>
        ))}
      </div>

      <div className="ops-lms-ds-filters">
        <label htmlFor={ids.q} className="ops:sr-only">
          Search questions
        </label>
        <input
          id={ids.q}
          className="ops-lms-input ops-lms-ds-search"
          type="search"
          maxLength={100}
          placeholder="Search questions, students, courses, lessons…"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <label htmlFor={ids.status} className="ops:sr-only">
          Status
        </label>
        <select id={ids.status} className="ops-lms-select" value={filters.status} onChange={(event) => go({ status: event.target.value })}>
          <option value="waiting">Waiting for you ({overview.waiting})</option>
          <option value="answered">Answered</option>
          <option value="closed">Closed</option>
          <option value="any">Any status</option>
        </select>
        <label htmlFor={ids.course} className="ops:sr-only">
          Course
        </label>
        <select id={ids.course} className="ops-lms-select" value={filters.course} onChange={(event) => go({ course: event.target.value })}>
          <option value="">All courses</option>
          {overview.courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </select>
        <label htmlFor={ids.student} className="ops:sr-only">
          Student
        </label>
        <select id={ids.student} className="ops-lms-select" value={filters.student} onChange={(event) => go({ student: event.target.value })}>
          <option value="">All students</option>
          {overview.students.map((student) => (
            <option key={student.id} value={student.id}>
              {student.name}
            </option>
          ))}
        </select>
        <label htmlFor={ids.sort} className="ops:sr-only">
          Sort
        </label>
        <select id={ids.sort} className="ops-lms-select" value={filters.sort} onChange={(event) => go({ sort: event.target.value })}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <button
          type="button"
          className="ops-lms-icon-btn"
          onClick={() => {
            setText("");
            router.replace(href({ ...START, view: filters.view }), { scroll: false });
          }}
        >
          Clear
        </button>
      </div>

      <p className="ops:sr-only" role="status">
        {note}
      </p>

      {board.rows.length === 0 ? (
        <p className="ops-lms-ds-empty">{filters.status === "waiting" ? "Nothing waiting for you. Well done." : "No questions here yet."}</p>
      ) : (
        <div className="ops-lms-ds-list" role="region" aria-label="Questions">
          {!grouped
            ? board.rows.map((question) => <Question key={question.id} question={question} onReplied={() => setNote("Reply sent.")} />)
            : groupsOf(board.rows).map((group) => (
                <div key={group.key} role="region" className="ops-lms-ds-group" aria-label={group.label}>
                  <div className="ops-lms-ds-group-head">
                    <h2>{group.label}</h2>
                    <span className="ops-lms-muted">{group.total} total</span>
                    {filters.view !== "lesson" ? (
                      <button
                        type="button"
                        className="ops-lms-icon-btn"
                        aria-label={`Only this: ${group.label}`}
                        onClick={() => go(filters.view === "course" ? { course: group.key } : { student: group.key })}
                      >
                        Only this
                      </button>
                    ) : null}
                  </div>
                  {group.rows.map((question) => (
                    <Question key={question.id} question={question} onReplied={() => setNote("Reply sent.")} />
                  ))}
                </div>
              ))}
        </div>
      )}

      {board.total > 0 ? (
        <nav className="ops-lms-pager" aria-label="Question pages">
          <span className="ops-lms-muted">
            Showing {(board.page - 1) * PAGE + 1}–{Math.min(board.page * PAGE, board.total)} of {board.total}
          </span>
          <span className="ops-lms-pager-pages">
            <span className="ops-lms-muted">
              Page {board.page} of {pages}
            </span>
            {board.page > 1 ? (
              <Link className="ops-lms-pager-btn" href={href(filters, board.page - 1)} aria-label="Previous page">
                ‹
              </Link>
            ) : (
              <span className="ops-lms-pager-btn is-off" aria-hidden="true">
                ‹
              </span>
            )}
            {board.page < pages ? (
              <Link className="ops-lms-pager-btn" href={href(filters, board.page + 1)} aria-label="Next page">
                ›
              </Link>
            ) : (
              <span className="ops-lms-pager-btn is-off" aria-hidden="true">
                ›
              </span>
            )}
          </span>
        </nav>
      ) : null}
    </div>
  );
}

function Question({ question: d, onReplied }: { question: LmsBoardQuestion; onReplied: () => void }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const status = DISCUSSION_STATUS[d.status];
  const title = d.title || (d.body.length > 80 ? `${d.body.slice(0, 80)}…` : d.body);

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await teachApi(`/api/lms/teach/discussions/${d.id}/reply`, "POST", { body: text });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setText("");
    onReplied();
    router.refresh();
  }

  return (
    <article className="ops-lms-card ops-lms-ds-question" aria-label={`Question: ${title}`}>
      <p className="ops-lms-ds-meta">
        <span className="ops-lms-chip ops-lms-chip--muted">Question</span>
        <span className={`ops-lms-chip ops-lms-chip--${status.chip}`}>{status.label}</span>
        <span className="ops-lms-muted">
          {d.course_title} · {d.lesson_title ?? "Whole course"}
        </span>
      </p>
      <h2 className="ops-lms-ds-title">
        <Link href={`/ops/lms/teach/discussions/${d.id}`}>{title}</Link>
      </h2>
      {d.title ? <p className="ops-lms-ds-text">{d.body}</p> : null}
      <p className="ops-lms-muted ops-lms-ds-by">
        {d.student_name}
        {d.pgs_code ? ` (${d.pgs_code})` : ""} · {ago(d.created_at)}
      </p>
      {d.replies.length > 0 ? (
        <ol className="ops-lms-ds-thread" aria-label="Replies">
          {d.replies.map((reply) => (
            <li key={reply.id} className={reply.sender_kind === "creator" ? "is-you" : "is-again"}>
              <p className="ops-lms-ds-who">
                <strong>{reply.sender_kind === "creator" ? "You" : reply.name}</strong>{" "}
                <span className={`ops-lms-chip ${reply.sender_kind === "creator" ? "ops-lms-chip--phase" : "ops-lms-chip--muted"}`}>
                  {reply.sender_kind === "creator" ? "Teacher" : "Asked again"}
                </span>
                <span className="ops-lms-muted"> · {ago(reply.at)}</span>
              </p>
              <p className="ops-lms-ds-text">{reply.body}</p>
            </li>
          ))}
        </ol>
      ) : null}
      {error ? (
        <p className="ops-lms-error" role="alert">
          {error}
        </p>
      ) : null}
      {d.status !== "closed" ? (
        <form className="ops-lms-ds-reply" onSubmit={(event) => void send(event)}>
          <label htmlFor={fieldId} className="ops:sr-only">
            Reply to {d.student_name}
          </label>
          <input id={fieldId} className="ops-lms-input" placeholder="Write a reply…" maxLength={5000} value={text} onChange={(event) => setText(event.target.value)} />
          <button type="submit" className="ops-lms-btn" disabled={busy || !text.trim()}>
            {busy ? "Sending…" : "Reply"}
          </button>
        </form>
      ) : null}
    </article>
  );
}

/** The page's questions in their boxes, in the server's order (a box can carry on to the next page). */
function groupsOf(rows: LmsBoardQuestion[]) {
  const groups: { key: string; label: string; total: number; rows: LmsBoardQuestion[] }[] = [];
  for (const row of rows) {
    if (!row.group) continue;
    const last = groups.at(-1);
    if (last?.key === row.group.key) last.rows.push(row);
    else groups.push({ ...row.group, rows: [row] });
  }
  return groups;
}
