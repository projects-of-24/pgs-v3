"use client";

/**
 * Course management, as OAS Admin → Course management (CourseManagementPage): tiles, a search
 * across courses, teachers, categories, lessons and students, quick filters (they wait for orders,
 * "—"), Price / Status / Teacher / Category / Level / Sort, and every course 20 a page with
 * Details (learning numbers, who is taking it, recent activity, where they get to), Preview as
 * buyer and Archive / Restore (PGS's working version of OAS's Hide). In the PGS look.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { LmsCourseBoard, LmsCourseBoardFilters, LmsCourseBoardRow, LmsCourseLearning } from "@/features/lms/lms-admin-data";
import { LmsCourseStatusActions } from "@/features/lms/lms-admin-widgets";
import { courseStateLabel, courseStateTone } from "@/features/lms/lms-course-types";
import { LmsPager } from "@/features/lms/lms-my-students";
import { lastActive } from "@/features/lms/lms-people-list";
import { teachApi } from "@/features/lms/lms-teach-client";

const WAITS = "—";
const WAITS_TITLE = "Shown once students and orders exist";
const QUICK = ["Needs attention", "Live, no students", "Low progress (<25%)", "No one learning this week", "Has refunds", "Top sellers"];
const STATUSES: [LmsCourseBoardFilters["status"], string][] = [
  ["published", "Live"],
  ["pending_review", "In review"],
  ["changes_requested", "Changes requested"],
  ["draft", "Draft"],
  ["archived", "Archived"]
];
const SEEN = { completed: "Completed", learning: "Learning", not_started: "Not started" } as const;

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const priceOf = (c: LmsCourseBoardRow) => (c.is_free || !Number(c.price) ? "Free" : rupees.format(Number(c.price)));
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const facts = (c: LmsCourseBoardRow) =>
  [c.category_name, c.level_name, priceOf(c), `${c.lesson_count} lesson${c.lesson_count === 1 ? "" : "s"}`].filter(Boolean).join(" · ");

function Tile({ label, n, note }: { label: string; n: string | number | null | undefined; note: string }) {
  return (
    <div className="ops-lms-tile ops-lms-cm-tile" title={n == null ? WAITS_TITLE : undefined}>
      <span>{label}</span>
      <strong className="ops-lms-tile-n">{n ?? WAITS}</strong>
      <small>{note}</small>
    </div>
  );
}

export function LmsCourseBoardView({ board, filters }: { board: LmsCourseBoard; filters: LmsCourseBoardFilters }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [text, setText] = useState(filters.q);
  const [open, setOpen] = useState<string | null>(null);
  const first = useRef(true);
  const ids = { q: useId(), price: useId(), status: useId(), teacher: useId(), category: useId(), level: useId(), sort: useId() };
  const o = board.overview;
  const filtered = Boolean(filters.q || filters.price || filters.status || filters.teacher || filters.category || filters.level);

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

  const select = (key: keyof typeof ids, label: string, all: string, value: string | null, options: [string, string][]) => (
    <div className="ops-lms-field">
      <label htmlFor={ids[key]}>{label}</label>
      <select id={ids[key]} className="ops-lms-select" value={value ?? ""} onChange={(event) => setFilter(key, event.target.value)}>
        <option value="">{all}</option>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
  const named = (rows: { id: string; name: string }[]) => rows.map((r): [string, string] => [r.id, r.name]);

  return (
    <div className="ops-lms ops-lms-cm">
      <div role="region" className="ops-lms-tiles ops-lms-cm-tiles" aria-label="Courses at a glance">
        <Tile label="Courses" n={o.courses} note={`${o.live} live · ${o.in_review} in review · ${o.draft} draft${o.archived ? ` · ${o.archived} archived` : ""}`} />
        <Tile label="Teachers" n={o.teachers} note="with at least one course" />
        <Tile label="Active students" n={o.active_students} note="learning in the last 7 days" />
        <Tile label="Average progress" n={o.average_progress == null ? null : `${o.average_progress}%`} note="across live courses" />
        <Tile label="Sales" n={null} note="paid orders" />
      </div>

      <div role="search" aria-label="Find courses">
        <label htmlFor={ids.q} className="ops:sr-only">
          Search courses
        </label>
        <input
          id={ids.q}
          className="ops-lms-input ops-lms-cm-search"
          type="search"
          maxLength={100}
          placeholder="Search courses, teachers, categories, lessons or students…"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>

      <div className="ops-lms-cm-quick" role="group" aria-label="Quick filters">
        {QUICK.map((label) => (
          <button key={label} type="button" className="ops-lms-ds-view" disabled title={WAITS_TITLE}>
            {label} · {WAITS}
          </button>
        ))}
      </div>

      <div className="ops-lms-card ops-lms-cm-filters" role="group" aria-label="Filters">
        {select("price", "Price", "Free and paid", filters.price, [
          ["free", "Free"],
          ["paid", "Paid"]
        ])}
        {select("status", "Status", "All statuses", filters.status, STATUSES)}
        {select("teacher", "Teacher", "All teachers", filters.teacher, named(o.teacher_options))}
        {select("category", "Category", "All categories", filters.category, named(o.categories))}
        {select("level", "Level", "All levels", filters.level, named(o.levels))}
        <div className="ops-lms-field">
          <label htmlFor={ids.sort}>Sort by</label>
          <select id={ids.sort} className="ops-lms-select" value={filters.sort} onChange={(event) => setFilter("sort", event.target.value === "newest" ? null : event.target.value)}>
            <option value="students" disabled>
              Most students
            </option>
            <option value="newest">Newest first</option>
            <option value="updated">Last changed</option>
            <option value="title">Title A–Z</option>
          </select>
        </div>
      </div>

      <div className="ops-lms-cm-bar">
        <span className="ops-lms-muted">
          Showing {board.rows.length} of {board.total.toLocaleString("en-IN")} courses
        </span>
        <button type="button" className="ops-lms-icon-btn" disabled title={WAITS_TITLE}>
          Export CSV
        </button>
      </div>

      {board.rows.length === 0 ? (
        <p className="ops-lms-ds-empty">{filtered ? "No course matches." : "No courses yet."}</p>
      ) : (
        <div className="ops-lms-table-wrap ops-lms-st-box" role="region" aria-label="Courses list" tabIndex={0}>
          <table className="ops-lms-table ops-lms-cm-table" aria-label="Courses">
            <thead>
              <tr>
                <th scope="col">Course</th>
                <th scope="col">Teacher</th>
                <th scope="col">Status</th>
                <th scope="col" className="is-num">
                  Students
                </th>
                <th scope="col">Progress</th>
                <th scope="col" className="is-num">
                  Sales
                </th>
                <th scope="col" className="is-num">
                  Rating
                </th>
                <th scope="col">
                  <span className="ops:sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((c) => {
                const isOpen = open === c.id;
                return (
                  <Fragment key={c.id}>
                    <tr>
                      <th scope="row">
                        <b>{c.title}</b>
                        <small className="ops-lms-people-email">{facts(c)}</small>
                      </th>
                      <td>{c.teacher_name}</td>
                      <td>
                        <span className={`ops-lms-chip ops-lms-chip--status-${courseStateTone(c)}`}>{courseStateLabel(c)}</span>
                        <small className="ops-lms-people-email">
                          {c.version ? `v${c.version}` : ""}
                          {c.draft_status === "pending_review" && c.submitted_at ? ` · sent ${dateOf(c.submitted_at)}` : ""}
                        </small>
                      </td>
                      <td className="is-num">{c.students}</td>
                      <td>
                        <span className="ops-lms-progress-track ops-lms-cm-track" aria-hidden="true">
                          <span style={{ width: `${c.avg_progress ?? 0}%` }} />
                        </span>
                        <small className="ops-lms-people-email">{c.avg_progress == null ? WAITS : `${c.avg_progress}% average`}</small>
                      </td>
                      <td className="is-num" title={WAITS_TITLE}>
                        {WAITS}
                      </td>
                      <td className="is-num">{c.rating.average ? `${c.rating.average}★ (${c.rating.count})` : WAITS}</td>
                      <td>
                        <div className="ops-lms-cm-actions">
                          <button
                            type="button"
                            className={`ops-lms-icon-btn${isOpen ? " is-on" : ""}`}
                            aria-label={`${isOpen ? "Close" : "Details of"} ${c.title}`}
                            aria-expanded={isOpen}
                            onClick={() => setOpen(isOpen ? null : c.id)}
                          >
                            {isOpen ? "Close" : "Details"}
                          </button>
                          <Link className="ops-lms-icon-btn" href={`/ops/lms/admin/courses/${c.id}`} aria-label={`Preview ${c.title} as buyer`}>
                            Preview as buyer
                          </Link>
                          <LmsCourseStatusActions courseId={c.id} title={c.title} status={c.status} compact />
                        </div>
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="ops-lms-st-more">
                        <td colSpan={8}>
                          <CourseDetails course={c} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {board.total > 0 ? <LmsPager total={board.total} page={board.page} href={(n) => hrefWith({ page: n > 1 ? String(n) : null })} label="Courses pages" /> : null}
    </div>
  );
}

function CourseDetails({ course }: { course: LmsCourseBoardRow }) {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<LmsCourseLearning | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    let live = true;
    void teachApi(`/api/lms/admin/courses/${course.id}/learning${q ? `?q=${encodeURIComponent(q)}` : ""}`, "GET").then((result) => {
      if (!live) return;
      if (result.ok) setData(result.data.learning as LmsCourseLearning);
      else setError(result.message);
    });
    return () => {
      live = false;
    };
  }, [course.id, q]);

  const top = Math.max(1, data?.students ?? 0);
  return (
    <div role="region" className="ops-lms-cm-details" aria-label={`Details of ${course.title}`}>
      {error ? (
        <p className="ops-lms-status ops-lms-status--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="ops-lms-tiles ops-lms-cm-tiles">
        <Tile label="Active students" n={data?.active_7d} note="learning in the last 7 days" />
        <Tile label="Average progress" n={data?.avg_progress == null ? null : `${data.avg_progress}%`} note={data ? `${data.completed} finished` : "finished"} />
        <Tile label="Orders" n={null} note="refunded" />
        <Tile label="Rating" n={data?.rating.average ? `${data.rating.average}★` : null} note={data ? `${data.rating.count} reviews` : "reviews"} />
      </div>
      <div className="ops-lms-cm-cols">
        <div>
          <div className="ops-lms-cm-head">
            <h3>Who is taking it</h3>
            <input
              type="search"
              className="ops-lms-input"
              aria-label="Find a student"
              placeholder="Find a student"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
          {data && !data.who.length ? <p className="ops-lms-muted">{q ? "No student matches." : "No students yet."}</p> : null}
          {data?.who.length ? (
            <ul className="ops-lms-cm-who" aria-label="Who is taking it">
              {data.who.map((w) => (
                <li key={w.id}>
                  <span>
                    <b>{w.name}</b>
                    <small className="ops-lms-people-email">
                      {w.pgs_code ? `${w.pgs_code} · ` : ""}
                      {SEEN[w.status]} · last active {lastActive(w.last_active).toLowerCase()}
                    </small>
                  </span>
                  <b>{w.percent}%</b>
                </li>
              ))}
            </ul>
          ) : null}
          <h3>Recent activity</h3>
          {data && !data.recent.length ? <p className="ops-lms-muted">Nothing yet.</p> : null}
          {data?.recent.length ? (
            <ul className="ops-lms-cm-who" aria-label="Recent activity">
              {data.recent.map((r, i) => (
                <li key={i}>
                  <span>
                    <b>{r.name}</b> {r.status === "completed" ? "finished" : "opened"} {r.lesson}
                  </span>
                  <small className="ops-lms-muted">{dateOf(r.at)}</small>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div>
          <h3>Where they get to</h3>
          <p className="ops-lms-muted">Students who finished each lesson</p>
          {data && !data.lessons.length ? <p className="ops-lms-muted">No lessons yet.</p> : null}
          {data?.lessons.length ? (
            <ul className="ops-lms-st-bars" aria-label="Where they get to">
              {data.lessons.map((l) => (
                <li key={l.id}>
                  <span className="ops-lms-st-bars-row">
                    <span>{l.title}</span>
                    <b>{l.finished}</b>
                  </span>
                  <span className="ops-lms-progress-track" aria-hidden="true">
                    <span style={{ width: `${Math.round((l.finished / top) * 100)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}
