import { AdminPageHeader } from "@/components/admin-page-header";
import { listLmsEnrolments, listLmsPublishedCourses, searchParam } from "@/features/lms/lms-admin-data";
import { LmsGiveAccessForm, LmsRemoveAccessButton } from "@/features/lms/lms-admin-widgets";
import { lmsDate } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const SOURCES = { free: "Free", given: "Given", purchase: "Bought" } as const;

export default async function LmsCourseAccessPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireLmsMenuPage("lms-admin-access");
  const q = searchParam((await searchParams).q);
  const [courses, rows] = await Promise.all([listLmsPublishedCourses(), listLmsEnrolments(q, null)]);
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · People"
        title="Course access"
        description="Give a published course to a PGS student at no charge, or take back access given here. Every change is in the LMS audit log."
      />
      <div className="ops-lms">
        <div role="region" aria-labelledby="lms-give-heading" className="ops-lms-card">
          <h2 id="lms-give-heading">Give a course</h2>
          <p>The student gets the live version and keeps the course&apos;s access period (lifetime or months).</p>
          <LmsGiveAccessForm courses={courses} />
        </div>

        <form className="ops-lms-card ops-lms-add" role="search" aria-label="Find access" method="get">
          <label className="ops-lms-field" style={{ flex: "1 1 320px" }}>
            <span>Search access</span>
            <input className="ops-lms-input" name="q" defaultValue={q} placeholder="Student, PGS code, email or course" maxLength={100} />
          </label>
          <button type="submit" className="ops-lms-btn ops-lms-btn--align">
            Search
          </button>
        </form>

        <div role="region" aria-label="Who has which course" className="ops-lms-card">
          {rows.length === 0 ? (
            <p className="ops-lms-empty">{q ? "Nothing matches." : "No student has an LMS course yet."}</p>
          ) : (
            <div className="ops-lms-table-wrap">
              <table className="ops-lms-table">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Course</th>
                    <th scope="col">How</th>
                    <th scope="col">Since</th>
                    <th scope="col">Ends</th>
                    <th scope="col">
                      <span className="ops:sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.enrolment_id}>
                      <td>
                        <strong>{row.full_name || "No name"}</strong>
                        <br />
                        <small className="ops-lms-hint">
                          {row.pgs_code} · {row.email}
                        </small>
                      </td>
                      <td>{row.course_title}</td>
                      <td>
                        {SOURCES[row.source]}
                        {row.source === "given" ? (
                          <small className="ops-lms-hint" style={{ display: "block" }}>
                            {row.given_by_name ? `by ${row.given_by_name}` : ""}
                            {row.reason ? ` · ${row.reason}` : ""}
                          </small>
                        ) : null}
                      </td>
                      <td>{lmsDate(row.created_at)}</td>
                      <td>{row.access_ends_at ? lmsDate(row.access_ends_at) : "Lifetime"}</td>
                      <td>
                        {row.source === "given" ? (
                          <LmsRemoveAccessButton enrolmentId={row.enrolment_id} label={`"${row.course_title}" from ${row.full_name || "this student"}`} />
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
