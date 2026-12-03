import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { courseStateLabel, courseStateTone } from "@/features/lms/lms-course-types";
import { loadLmsTeachDashboard } from "@/features/lms/lms-dashboard-data";
import { loadMyLmsMenus, requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const WAITS = "—";
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const price = (course: { price: number | null; is_free: boolean | null }) =>
  course.is_free ? "Free" : course.price ? `₹${Number(course.price).toLocaleString("en-IN")}` : "No price yet";

function Tile({ n, label, small, href, hot }: { n: number | string; label: string; small: string; href?: string; hot?: boolean }) {
  const body = (
    <>
      <strong className="ops-lms-tile-n">{n}</strong>
      <span>{label}</span>
      <small>{small}</small>
    </>
  );
  const className = `ops-lms-tile${hot ? " is-hot" : ""}`;
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

export default async function LmsCreatorDashboardPage() {
  await requireLmsMenuPage("lms-teach-dashboard");
  const [data, menus] = await Promise.all([loadLmsTeachDashboard(), loadMyLmsMenus()]);
  const can = (key: Parameters<typeof menus.has>[0]) => menus.has(key);
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator)"
        title={`Hi, ${firstName(data.name)}`}
        description="What needs you today, and how your courses are doing."
        actions={
          can("lms-teach-courses") ? (
            <Link href="/ops/lms/teach/courses" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
              Your courses
            </Link>
          ) : undefined
        }
      />
      <div className="ops-lms">
        <section className="ops-lms-tiles" aria-label="At a glance">
          <Tile
            n={data.questions_waiting}
            label="Questions waiting"
            small="Learners asked, you haven't replied"
            href={can("lms-teach-discussions") ? "/ops/lms/teach/discussions" : undefined}
            hot={data.questions_waiting > 0}
          />
          <Tile n={data.learners} label="Learners" small="With access now" href={can("lms-teach-students") ? "/ops/lms/teach/students" : undefined} />
          <Tile n={WAITS} label="Sales, last 30 days" small="Comes with checkout" />
          <Tile n={data.completions} label="Completions" small="Course finished under the completion rules" />
        </section>

        {data.changes_requested > 0 || data.in_review > 0 ? (
          <div className="ops-lms-note" role="note">
            {data.changes_requested > 0 ? `${data.changes_requested} ${data.changes_requested === 1 ? "course needs" : "courses need"} changes from the reviewer. ` : ""}
            {data.in_review > 0 ? `${data.in_review} waiting for review.` : ""}
          </div>
        ) : null}

        <div role="region" aria-labelledby="lms-dash-courses" className="ops-lms-card">
          <div className="ops-lms-card-head">
            <h2 id="lms-dash-courses">Courses</h2>
            {data.total > data.courses.length && can("lms-teach-courses") ? <Link href="/ops/lms/teach/courses">See all {data.total}</Link> : null}
          </div>
          {data.courses.length === 0 ? (
            <p className="ops-lms-empty">No courses yet. Make your first one in My courses.</p>
          ) : (
            <div className="ops-lms-table-wrap">
              <table className="ops-lms-table">
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="is-num">
                      Learners
                    </th>
                    <th scope="col" className="is-num">
                      Completed
                    </th>
                    <th scope="col" className="is-num">
                      Sales
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.courses.map((course) => (
                    <tr key={course.id}>
                      <td>
                        {can("lms-teach-courses") ? (
                          <Link href={`/ops/lms/teach/courses/${course.id}`}>
                            <strong>{course.title}</strong>
                          </Link>
                        ) : (
                          <strong>{course.title}</strong>
                        )}
                        <br />
                        <small className="ops-lms-hint">
                          {course.lessons} {course.lessons === 1 ? "lesson" : "lessons"} · {price(course)}
                        </small>
                      </td>
                      <td>
                        <span className={`ops-lms-chip ops-lms-chip--status-${courseStateTone(course)}`}>{courseStateLabel(course)}</span>
                      </td>
                      <td className="is-num">{course.learners}</td>
                      <td className="is-num">{course.completed}</td>
                      <td className="is-num">{WAITS}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div role="region" aria-labelledby="lms-dash-ratings" className="ops-lms-card">
          <h2 id="lms-dash-ratings">Ratings</h2>
          <p className="ops-lms-muted" style={{ margin: 0 }}>
            {data.ratings ? `${data.rating}★ average from ${data.ratings} approved ${data.ratings === 1 ? "rating" : "ratings"}.` : "No approved ratings yet."}
          </p>
        </div>

        <div role="region" aria-labelledby="lms-dash-sales" className="ops-lms-card">
          <h2 id="lms-dash-sales">Latest sales</h2>
          <p className="ops-lms-empty">Sales show here once learners can buy your courses.</p>
        </div>
      </div>
    </div>
  );
}
