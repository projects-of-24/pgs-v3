"use client";

/**
 * My students, as OAS Creator Studio → My students (StudentsPage): eight tiles, New students per
 * week / Where students are / How they joined, By course (20 a page) and Students with search,
 * course, joined-by and sort (20 a page), each row opening its details. In the PGS look. The
 * amount paid and Export CSV wait for checkout, as in OAS ("—").
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { LmsJoinedBy, LmsLearnerStatus, LmsPaged, LmsStudentRow, LmsStudentsCourseRow, LmsStudentsFilters, LmsStudentsOverview } from "@/features/lms/lms-dashboard-data";
import { lastActive } from "@/features/lms/lms-people-list";

const PAGE = 20;
const WAITS = "—";
const JOINED: Record<LmsJoinedBy, [string, string]> = {
  purchase: ["Bought", "muted"],
  free: ["Free enrol", "ok"],
  given: ["Given by PGS", "info"]
};
const STATUS: Record<LmsLearnerStatus, [string, string]> = {
  learning: ["Learning", "info"],
  not_started: ["Not started", "muted"],
  completed: ["Completed", "ok"]
};
const WHERE: [keyof LmsStudentsOverview["where"], string][] = [
  ["none", "0%"],
  ["quarter", "1–25%"],
  ["half", "26–50%"],
  ["three_quarters", "51–75%"],
  ["almost", "76–99%"],
  ["done", "Done"]
];

const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;
const minutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const weekLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function Progress({ percent, done, required }: { percent: number; done?: number; required?: number }) {
  return (
    <span className="ops-lms-st-progress">
      <span className="ops-lms-st-progress-row">
        <span className="ops-lms-progress-track" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </span>
        <b>{percent}%</b>
      </span>
      {done != null ? (
        <small className="ops-lms-muted">
          {done}/{required} lessons
        </small>
      ) : null}
    </span>
  );
}

function Tile({ n, label, small, hot = false }: { n: string | number; label: string; small?: string; hot?: boolean }) {
  return (
    <div className={`ops-lms-tile${hot ? " is-hot" : ""}`}>
      <strong className="ops-lms-tile-n">{n}</strong>
      <span>{label}</span>
      {small ? <small>{small}</small> : null}
    </div>
  );
}

export function LmsPager({ total, page, href, label }: { total: number; page: number; href: (n: number) => string; label: string }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const from = total ? (page - 1) * PAGE + 1 : 0;
  const to = Math.min(page * PAGE, total);
  return (
    <nav className="ops-lms-pager" aria-label={label}>
      <span className="ops-lms-muted">
        Showing {from}–{to} of {total.toLocaleString("en-IN")}
      </span>
      <span className="ops-lms-pager-pages">
        <span className="ops-lms-muted">
          Page {page} of {pages}
        </span>
        {page > 1 ? (
          <Link className="ops-lms-pager-btn" href={href(page - 1)} aria-label="Previous page" scroll={false}>
            ‹
          </Link>
        ) : (
          <span className="ops-lms-pager-btn is-off" aria-hidden="true">
            ‹
          </span>
        )}
        {page < pages ? (
          <Link className="ops-lms-pager-btn" href={href(page + 1)} aria-label="Next page" scroll={false}>
            ›
          </Link>
        ) : (
          <span className="ops-lms-pager-btn is-off" aria-hidden="true">
            ›
          </span>
        )}
      </span>
    </nav>
  );
}

export function LmsMyStudents({
  overview: o,
  courses,
  students,
  filters
}: {
  overview: LmsStudentsOverview;
  courses: LmsPaged<LmsStudentsCourseRow>;
  students: LmsPaged<LmsStudentRow>;
  filters: LmsStudentsFilters;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [text, setText] = useState(filters.q);
  const [open, setOpen] = useState<string | null>(null);
  const first = useRef(true);
  const ids = { q: useId(), course: useId(), joined: useId(), sort: useId() };

  const hrefWith = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(search.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const setFilter = (key: string, value: string) => router.replace(hrefWith({ [key]: value || null, page: null }), { scroll: false });

  // Search as you type (as OAS), back to page 1.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => setFilter("q", text.trim()), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text starts a search
  }, [text]);

  const topWeek = Math.max(1, ...o.weeks.map((w) => w.count));
  const filtered = Boolean(filters.q || filters.course || filters.joined);

  return (
    <div className="ops-lms ops-lms-st">
      <div className="ops-lms-st-actions">
        <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled title="Export comes later">
          Export CSV
        </button>
      </div>

      <div role="region" className="ops-lms-tiles" aria-label="Your students at a glance">
        <Tile n={o.students} label="Students" small={plural(o.enrolments, "enrolment")} hot />
        <Tile n={o.active_week} label="Active this week" small={o.students ? `${pct(o.active_week, o.students)}% of students` : undefined} />
        <Tile n={`${o.average_progress}%`} label="Average progress" />
        <Tile n={o.completed} label="Completed" small={o.enrolments ? `${pct(o.completed, o.enrolments)}% completion · certificates` : "Certificates"} />
        <Tile n={o.at_risk} label="At risk" small="No activity in 7+ days" />
        <Tile n={o.rating.average ?? WAITS} label="Avg rating from students" small={plural(o.rating.count, "rating")} />
        <Tile n={WAITS} label="Paid by these students" />
        <Tile n={minutes(o.watch_minutes)} label="Watch time" />
      </div>

      <div className="ops-lms-st-charts">
        <div role="region" className="ops-lms-card" aria-labelledby="lms-st-weeks">
          <h2 id="lms-st-weeks">New students per week</h2>
          <ol className="ops-lms-st-weeks">
            {o.weeks.map((w) => (
              <li key={w.week} aria-label={`Week of ${weekLabel(w.week)}: ${plural(w.count, "new student")}`}>
                <span className="ops-lms-st-weeks-n" aria-hidden="true">
                  {w.count || ""}
                </span>
                <span className="ops-lms-st-weeks-bar" style={{ height: `${Math.round((w.count / topWeek) * 100)}%` }} aria-hidden="true" />
                <span className="ops-lms-st-weeks-day" aria-hidden="true">
                  {weekLabel(w.week)}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div role="region" className="ops-lms-card" aria-labelledby="lms-st-where">
          <h2 id="lms-st-where">Where students are</h2>
          <ul className="ops-lms-st-bars" aria-label="Enrolments by progress">
            {WHERE.map(([key, label]) => (
              <li key={key}>
                <span className="ops-lms-st-bars-row">
                  <span>{label}</span>
                  <b>{o.where[key]}</b>
                </span>
                <span className="ops-lms-progress-track" aria-hidden="true">
                  <span style={{ width: `${pct(o.where[key], o.enrolments)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div role="region" className="ops-lms-card" aria-labelledby="lms-st-joined">
          <h2 id="lms-st-joined">How they joined</h2>
          <ul className="ops-lms-st-bars">
            {(Object.keys(JOINED) as LmsJoinedBy[]).map((key) => (
              <li key={key}>
                <span className="ops-lms-st-bars-row">
                  <span>{JOINED[key][0]}</span>
                  <b>{o.joined[key]}</b>
                </span>
                <span className="ops-lms-progress-track" aria-hidden="true">
                  <span style={{ width: `${pct(o.joined[key], o.enrolments)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <h2 className="ops-lms-st-h2">By course</h2>
      {courses.rows.length === 0 ? (
        <p className="ops-lms-ds-empty">No live courses yet. Make your first one in My courses.</p>
      ) : (
        <>
          <div className="ops-lms-table-wrap ops-lms-st-box" role="region" aria-label="Students by course" tabIndex={0}>
            <table className="ops-lms-table">
              <thead>
                <tr>
                  <th scope="col">Course</th>
                  <th scope="col" className="is-num">
                    Students
                  </th>
                  <th scope="col" className="is-num">
                    Active 7d
                  </th>
                  <th scope="col">Avg progress</th>
                  <th scope="col" className="is-num">
                    Completed
                  </th>
                  <th scope="col" className="is-num">
                    At risk
                  </th>
                  <th scope="col" className="is-num">
                    Questions
                  </th>
                  <th scope="col" className="is-num">
                    Rating
                  </th>
                </tr>
              </thead>
              <tbody>
                {courses.rows.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      <b>{c.title}</b>
                    </th>
                    <td className="is-num">{c.students}</td>
                    <td className="is-num">{c.active_7d}</td>
                    <td>{c.avg_progress == null ? WAITS : <Progress percent={c.avg_progress} />}</td>
                    <td className="is-num">{c.completed}</td>
                    <td className="is-num">{c.at_risk ? <span className="ops-lms-st-risk">{c.at_risk}</span> : WAITS}</td>
                    <td className="is-num">{c.questions}</td>
                    <td className="is-num">{c.rating == null ? WAITS : `${c.rating}★`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {courses.total > PAGE ? <LmsPager total={courses.total} page={courses.page} href={(n) => hrefWith({ cpage: n > 1 ? String(n) : null })} label="Courses pages" /> : null}
        </>
      )}

      <h2 className="ops-lms-st-h2">Students</h2>
      <div className="ops-lms-ds-filters" role="search" aria-label="Find students">
        <label htmlFor={ids.q} className="ops:sr-only">
          Search students
        </label>
        <input
          id={ids.q}
          className="ops-lms-input ops-lms-ds-search"
          type="search"
          maxLength={100}
          placeholder="Search name, PGS code or course"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <label htmlFor={ids.course} className="ops:sr-only">
          Course
        </label>
        <select id={ids.course} className="ops-lms-select" value={filters.course ?? ""} onChange={(event) => setFilter("course", event.target.value)}>
          <option value="">All courses</option>
          {o.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <label htmlFor={ids.joined} className="ops:sr-only">
          Joined by
        </label>
        <select id={ids.joined} className="ops-lms-select" value={filters.joined ?? ""} onChange={(event) => setFilter("joined", event.target.value)}>
          <option value="">Any way in</option>
          <option value="purchase">Bought</option>
          <option value="free">Free enrol</option>
          <option value="given">Given by PGS</option>
        </select>
        <label htmlFor={ids.sort} className="ops:sr-only">
          Sort
        </label>
        <select id={ids.sort} className="ops-lms-select" value={filters.sort} onChange={(event) => setFilter("sort", event.target.value === "joined" ? "" : event.target.value)}>
          <option value="joined">Recently joined</option>
          <option value="active">Recently active</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>

      {students.rows.length === 0 ? (
        <p className="ops-lms-ds-empty">{filtered ? "Nobody matches." : "No students here yet. They show here once PGS students get your live courses."}</p>
      ) : (
        <div className="ops-lms-table-wrap ops-lms-st-box" role="region" aria-label="Students" tabIndex={0}>
          <table className="ops-lms-table ops-lms-st-table">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Course</th>
                <th scope="col">Status</th>
                <th scope="col">Progress</th>
                <th scope="col">Last active</th>
                <th scope="col">Joined</th>
                <th scope="col">Engagement</th>
                <th scope="col">
                  <span className="ops:sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {students.rows.map((r) => {
                const [joined, joinedTone] = JOINED[r.source];
                const [state, stateTone] = STATUS[r.status];
                const shown = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr>
                      <th scope="row">
                        <b>{r.name}</b>
                        {r.pgs_code ? <small className="ops-lms-people-email">{r.pgs_code}</small> : null}
                      </th>
                      <td>{r.course_title}</td>
                      <td>
                        <span className="ops-lms-st-chips">
                          {r.active ? <span className={`ops-lms-chip ops-lms-chip--${stateTone}`}>{state}</span> : <span className="ops-lms-chip ops-lms-chip--muted">Access ended</span>}
                          {r.at_risk ? <span className="ops-lms-chip ops-lms-chip--warn">At risk</span> : null}
                          <span className={`ops-lms-chip ops-lms-chip--${joinedTone}`}>{joined}</span>
                        </span>
                      </td>
                      <td>
                        <Progress percent={r.percent} done={r.done} required={r.required} />
                      </td>
                      <td>{lastActive(r.last_active)}</td>
                      <td>{lastActive(r.joined_at)}</td>
                      <td className="ops-lms-st-small">
                        <div>{plural(r.posts, "post")}</div>
                        {r.review ? <div>{r.review.rating}★ review</div> : null}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ops-lms-icon-btn"
                          aria-expanded={shown}
                          aria-label={`${shown ? "Hide" : "Details"}: ${r.name}, ${r.course_title}`}
                          onClick={() => setOpen(shown ? null : r.id)}
                        >
                          {shown ? "Hide" : "Details"}
                        </button>
                      </td>
                    </tr>
                    {shown ? (
                      <tr className="ops-lms-st-more">
                        <td colSpan={8}>
                          <dl className="ops-lms-st-facts">
                            <div>
                              <dt>Next lesson</dt>
                              <dd>{r.status === "completed" ? "All done" : (r.next_lesson ?? WAITS)}</dd>
                            </div>
                            <div>
                              <dt>Watch time</dt>
                              <dd>{minutes(r.watch_minutes)}</dd>
                            </div>
                            <div>
                              <dt>Paid</dt>
                              <dd>{WAITS}</dd>
                            </div>
                            <div>
                              <dt>Completed</dt>
                              <dd>{r.completed_at ? lastActive(r.completed_at) : "Not yet"}</dd>
                            </div>
                          </dl>
                          {r.review ? (
                            <Link className="ops-lms-icon-btn" href={`/ops/lms/teach/ratings?course=${r.course_id}&q=${encodeURIComponent(r.name)}`}>
                              See their review →
                            </Link>
                          ) : null}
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
      {students.total > 0 ? <LmsPager total={students.total} page={students.page} href={(n) => hrefWith({ page: n > 1 ? String(n) : null })} label="Students pages" /> : null}
    </div>
  );
}
