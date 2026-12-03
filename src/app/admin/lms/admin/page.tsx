import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { pageParam } from "@/features/lms/lms-admin-data";
import { loadLmsDashboard, loadLmsDashboardCourses, loadLmsDashboardTeachers, monthChange } from "@/features/lms/lms-dashboard-data";
import { loadMyLmsMenus, requireLmsMenuPage } from "@/features/lms/lms-server";
import { LmsWeeklyChart } from "@/features/lms/lms-weekly-chart";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const WAITS = "—";
const PAGE = 20;
type Tile = { n: number | string; label: string; small?: string; href: string; hot: boolean };
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";

function Pager({ total, page, param, other, label }: { total: number; page: number; param: string; other: Record<string, number>; label: string }) {
  if (total <= PAGE) return null;
  const pages = Math.ceil(total / PAGE);
  const href = (n: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...other, [param]: n })) if (value > 1) params.set(key, String(value));
    const qs = params.toString();
    return qs ? `/ops/lms/admin?${qs}` : "/ops/lms/admin";
  };
  return (
    <nav className="ops-lms-pager" aria-label={label}>
      <span className="ops-lms-muted">
        Showing {(page - 1) * PAGE + 1}–{Math.min(page * PAGE, total)} of {total.toLocaleString("en-IN")}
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

function Bars({ rows, note }: { rows: { label: string; value: number; share?: string }[]; note?: string }) {
  const top = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="ops-lms-st-bars">
      {rows.map((row, index) => (
        <li key={row.label}>
          <span className="ops-lms-st-bars-row">
            <span>{row.label}</span>
            <b>
              {row.value.toLocaleString("en-IN")}
              {row.share ? <span className="ops-lms-muted"> · {row.share}</span> : null}
            </b>
          </span>
          <span className={`ops-lms-progress-track ops-lms-ov-bar ops-lms-ov-bar--${index % 5}`} aria-hidden="true">
            <span style={{ width: `${(row.value / top) * 100}%` }} />
          </span>
        </li>
      ))}
      {note ? <li className="ops-lms-muted ops-lms-ov-note">{note}</li> : null}
    </ul>
  );
}

export default async function LmsOverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireLmsMenuPage("lms-admin-overview");
  const params = await searchParams;
  const cpage = pageParam(params.cpage);
  const tpage = pageParam(params.tpage);
  const [data, menus, courses, teachers] = await Promise.all([loadLmsDashboard(), loadMyLmsMenus(), loadLmsDashboardCourses(cpage), loadLmsDashboardTeachers(tpage)]);
  const t = data.tiles;
  const m = data.month;
  const f = data.funnel;
  const candidates: (false | Tile)[] = [
    t.reviews !== null && { n: t.reviews, label: "Courses to review", small: "Waiting or in review", href: "/ops/lms/admin/review-queue", hot: t.reviews > 0 },
    t.tickets !== null && {
      n: t.tickets,
      label: "Open tickets",
      small: t.tickets_high ? `${t.tickets_high} high priority` : "None high priority",
      href: "/ops/lms/admin/support",
      hot: (t.tickets_high ?? 0) > 0
    },
    t.ratings !== null && { n: t.ratings, label: "Ratings waiting for approval", href: "/ops/lms/admin/ratings", hot: t.ratings > 0 },
    t.signatures !== null && { n: t.signatures, label: "Signatures waiting", small: "For certificates", href: "/ops/lms/admin/completion", hot: t.signatures > 0 },
    t.webinars !== null && { n: t.webinars, label: "Webinars to approve", small: "Before students see them", href: "/ops/lms/admin/webinars", hot: t.webinars > 0 },
    menus.has("lms-admin-moderation") && { n: WAITS, label: "Posts that look like spam", small: "Comes with Moderation", href: "/ops/lms/admin/moderation", hot: false },
    menus.has("lms-admin-orders") && { n: WAITS, label: "Orders waiting on the provider", small: "Comes with checkout", href: "/ops/lms/admin/orders", hot: false },
    menus.has("lms-admin-analytics") && { n: WAITS, label: "Sales, last 30 days", small: "Comes with checkout", href: "/ops/lms/admin/analytics", hot: false }
  ];
  const tiles = candidates.filter((tile): tile is Tile => Boolean(tile));
  const share = (n: number) => (f.signups ? `${Math.round((n / f.signups) * 100)}%` : undefined);

  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow="LMS (Admin) · Operations" title={`Hi, ${firstName(data.name)}`} description="You see the numbers your permissions allow." />
      <div className="ops-lms ops-lms-ov">
        {tiles.length ? (
          <div role="region" className="ops-lms-tiles ops-lms-cm-tiles" aria-label="Needs you">
            {tiles.map((tile) => (
              <Link key={tile.label} href={tile.href} className={`ops-lms-tile${tile.hot ? " is-hot" : ""}`}>
                <strong className="ops-lms-tile-n">{tile.n}</strong>
                <span>{tile.label}</span>
                {tile.small ? <small>{tile.small}</small> : null}
              </Link>
            ))}
          </div>
        ) : null}

        <div role="region" aria-labelledby="lms-ov-month">
          <h2 id="lms-ov-month" className="ops-lms-st-h2">
            This month{" "}
            <small className="ops-lms-muted">
              day {m.day} of {m.days}
            </small>
          </h2>
          <div className="ops-lms-tiles ops-lms-cm-tiles ops-lms-ov-month">
            <div className="ops-lms-tile ops-lms-cm-tile">
              <span>New enrolments</span>
              <strong className="ops-lms-tile-n">{m.enrolments}</strong>
              <small>{monthChange(m.enrolments, m.enrolments_last)}</small>
            </div>
            <div className="ops-lms-tile ops-lms-cm-tile">
              <span>New sign-ups</span>
              <strong className="ops-lms-tile-n">{m.signups}</strong>
              <small>{monthChange(m.signups, m.signups_last)}</small>
            </div>
            <div className="ops-lms-tile ops-lms-cm-tile">
              <span>Completion rate</span>
              <strong className="ops-lms-tile-n">{m.completion_rate}%</strong>
              <small>Enrolments with every required lesson done</small>
            </div>
            <div className="ops-lms-tile ops-lms-cm-tile">
              <span>Average rating</span>
              <strong className="ops-lms-tile-n">{m.average_rating ? `${m.average_rating}★` : WAITS}</strong>
              <small>Approved ratings</small>
            </div>
            {menus.has("lms-admin-analytics") ? (
              <div className="ops-lms-tile ops-lms-cm-tile">
                <span>Revenue</span>
                <strong className="ops-lms-tile-n">{WAITS}</strong>
                <small>Comes with checkout</small>
              </div>
            ) : null}
          </div>
          <p className="ops-lms-muted ops-lms-ov-note">Monthly targets come later.</p>
        </div>

        <div className="ops-lms-ov-two">
          <div role="region" aria-label="Last 12 weeks" className="ops-lms-card">
            <LmsWeeklyChart weekly={data.weekly.map((w) => (data.tickets_metric ? w : { ...w, tickets: null }))} />
            <p className="ops-lms-muted ops-lms-ov-note">Revenue a week comes with checkout.</p>
          </div>
          <div role="region" aria-labelledby="lms-ov-funnel" className="ops-lms-card">
            <h2 id="lms-ov-funnel">Student funnel, last 30 days</h2>
            <Bars
              rows={[
                { label: "New sign-ups", value: f.signups },
                { label: "Enrolled", value: f.enrolled, share: share(f.enrolled) },
                { label: "Started a lesson", value: f.started, share: share(f.started) },
                { label: "Completed a course", value: f.completed, share: share(f.completed) },
                { label: "Left a review", value: f.reviewed, share: share(f.reviewed) }
              ]}
              note="% = share of new sign-ups who reached that step"
            />
          </div>
        </div>

        <ul className="ops-lms-totals" aria-label="Totals">
          {[
            ["Students", data.students],
            ["Active teachers", data.totals.creators],
            ["Published courses", data.totals.published],
            ["Active enrolments", data.totals.enrolments],
            ["Ratings", data.totals.ratings],
            ["Open tickets", data.totals.tickets]
          ].map(([label, n]) => (
            <li key={label}>
              <small>{label}</small>
              <strong>{n}</strong>
            </li>
          ))}
        </ul>

        <div className="ops-lms-ov-two ops-lms-ov-bottom">
          <div role="region" aria-labelledby="lms-ov-top" className="ops-lms-card">
            <h2 id="lms-ov-top">Top courses</h2>
            {courses.rows.length === 0 ? (
              <p className="ops-lms-empty">No published courses yet.</p>
            ) : (
              <div className="ops-lms-table-wrap">
                <table className="ops-lms-table">
                  <thead>
                    <tr>
                      <th scope="col">Course</th>
                      <th scope="col" className="is-num">
                        Students
                      </th>
                      <th scope="col" className="is-num">
                        Completed
                      </th>
                      <th scope="col" className="is-num">
                        Rating
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {courses.rows.map((c) => (
                      <tr key={c.id}>
                        <td>
                          {menus.has("lms-admin-courses") ? (
                            <Link href={`/ops/lms/admin/courses/${c.id}`}>
                              <strong>{c.title}</strong>
                            </Link>
                          ) : (
                            <strong>{c.title}</strong>
                          )}
                          <small className="ops-lms-people-email">{[c.teacher, c.category].filter(Boolean).join(" · ")}</small>
                        </td>
                        <td className="is-num">{c.students}</td>
                        <td className="is-num">{c.students ? `${c.completed} (${Math.round((c.completed / c.students) * 100)}%)` : "–"}</td>
                        <td className="is-num">{c.rating ? `${c.rating}★ (${c.ratings})` : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager total={courses.total} page={courses.page} param="cpage" other={{ tpage }} label="Pages of top courses" />
          </div>
          <div className="ops-lms-ov-stack">
            <div role="region" aria-labelledby="lms-ov-cats" className="ops-lms-card">
              <h2 id="lms-ov-cats">By category · students</h2>
              {data.categories.length ? (
                <Bars rows={data.categories.map((c) => ({ label: c.name, value: c.learners }))} />
              ) : (
                <p className="ops-lms-muted">No students in any category yet.</p>
              )}
            </div>
            <div role="region" aria-labelledby="lms-ov-teachers" className="ops-lms-card">
              <h2 id="lms-ov-teachers">Teachers</h2>
              {teachers.rows.length === 0 ? (
                <p className="ops-lms-empty">No teachers yet.</p>
              ) : (
                <div className="ops-lms-table-wrap">
                  <table className="ops-lms-table">
                    <thead>
                      <tr>
                        <th scope="col">Teacher</th>
                        <th scope="col" className="is-num">
                          Courses
                        </th>
                        <th scope="col" className="is-num">
                          Students
                        </th>
                        <th scope="col" className="is-num">
                          Rating
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {teachers.rows.map((x) => (
                        <tr key={x.id}>
                          <td>
                            <strong>{x.name}</strong>
                          </td>
                          <td className="is-num">{x.courses}</td>
                          <td className="is-num">{x.students}</td>
                          <td className="is-num">{x.rating ? `${x.rating}★` : "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager total={teachers.total} page={teachers.page} param="tpage" other={{ cpage }} label="Pages of teachers" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
