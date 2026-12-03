import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { listLmsReviews } from "@/features/lms/lms-admin-data";
import { REVIEW_STATUS_LABELS } from "@/features/lms/lms-course-types";
import { lmsDateTime } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsReviewQueuePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireLmsMenuPage("lms-admin-review");
  const view = (await searchParams).view === "closed" ? "closed" : "open";
  const rows = await listLmsReviews(view);
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Review queue"
        description="Courses creators sent for review. Open one to preview it, then approve it or ask for changes."
      />
      <div className="ops-lms">
        <nav className="ops-lms-tabs" aria-label="Review queue views">
          <Link href="/ops/lms/admin/review-queue" className="ops-lms-tab" aria-current={view === "open" ? "page" : undefined} aria-selected={view === "open"}>
            Waiting
          </Link>
          <Link
            href="/ops/lms/admin/review-queue?view=closed"
            className="ops-lms-tab"
            aria-current={view === "closed" ? "page" : undefined}
            aria-selected={view === "closed"}
          >
            Done
          </Link>
        </nav>
        <div role="region" aria-label={view === "open" ? "Waiting for review" : "Finished reviews"} className="ops-lms-card">
          {rows.length === 0 ? (
            <p className="ops-lms-empty">{view === "open" ? "Nothing is waiting for review." : "No finished reviews yet."}</p>
          ) : (
            <div className="ops-lms-table-wrap">
              <table className="ops-lms-table">
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Creator</th>
                    <th scope="col">Version</th>
                    <th scope="col">Sent</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reviewer</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.review_id}>
                      <td>
                        <Link href={`/ops/lms/admin/review-queue/${row.review_id}`} className="ops-lms-link">
                          {row.course_title}
                        </Link>
                      </td>
                      <td>{row.creator_name}</td>
                      <td>
                        {row.version_no}
                        {row.is_update ? <span className="ops-lms-muted"> (update)</span> : <span className="ops-lms-muted"> (new)</span>}
                      </td>
                      <td>{lmsDateTime(row.submitted_at)}</td>
                      <td>
                        <span className={`ops-lms-chip ops-lms-chip--review-${row.status}`}>{REVIEW_STATUS_LABELS[row.status]}</span>
                      </td>
                      <td>{row.reviewer_name ?? <span className="ops-lms-muted">—</span>}</td>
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
