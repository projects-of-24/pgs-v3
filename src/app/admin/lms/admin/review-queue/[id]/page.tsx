import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { loadLmsReviewDetail } from "@/features/lms/lms-admin-data";
import { LmsReviewActions } from "@/features/lms/lms-admin-widgets";
import { courseChecklist } from "@/features/lms/lms-checklist";
import { loadLmsCourseDetail, loadLmsCourseOptions, loadLmsPreviewFacts } from "@/features/lms/lms-course-data";
import { LmsCoursePreview } from "@/features/lms/lms-course-preview";
import { REVIEW_STATUS_LABELS } from "@/features/lms/lms-course-types";
import { lmsDateTime } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { loadLmsCourseTemplate } from "@/features/lms/lms-setup-data";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: Record<string, string> = {
  submitted: "Sent for review",
  claimed: "Started review",
  approved: "Approved and published",
  changes_requested: "Asked for changes",
  withdrawn: "Withdrawn by the creator",
  commented: "Commented"
};

export default async function LmsReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireLmsMenuPage("lms-admin-review");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const review = await loadLmsReviewDetail(id);
  if (!review) notFound();
  const [course, template] = await Promise.all([
    loadLmsCourseDetail(review.course_id, { versionId: review.version_id }),
    loadLmsCourseTemplate()
  ]);
  if (!course) notFound();
  const [options, facts] = await Promise.all([loadLmsCourseOptions(course.category_id), loadLmsPreviewFacts(course.id)]);
  const category = options.categories.find((option) => option.id === course.category_id)?.name.replace(/ \(hidden\)$/, "");
  const level = options.levels.find((option) => option.id === course.level_id)?.name;
  const checklist = courseChecklist(course, template);
  const isSuperAdmin = context.roles.includes("super_admin");
  // The database applies the same rules again on every decision.
  const blockedReason =
    template.approval_mode === "super_admin_only" && !isSuperAdmin
      ? "The course template says only Super Admin approves courses. You can preview it here."
      : review.creator_id === context.user.id && !isSuperAdmin
        ? "This is your own course, so someone else reviews it."
        : null;

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Review queue"
        title={course.title}
        description={`Version ${review.version_no} by ${review.creator_name}${review.is_update ? " (an update to a live course)" : " (first publish)"}.`}
        actions={
          <Link href="/ops/lms/admin/review-queue" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
            Back to queue
          </Link>
        }
      />
      <div className="ops-lms ops-lms-editor">
        <div className="ops-lms-editor-grid">
          <LmsCoursePreview course={course} category={category} level={level} facts={facts} inspect />
          <aside className="ops-lms-card ops-lms-checklist" aria-labelledby="lms-review-heading">
            <h2 id="lms-review-heading">Review</h2>
            <p>
              <span className={`ops-lms-chip ops-lms-chip--review-${review.status}`}>{REVIEW_STATUS_LABELS[review.status]}</span>
              {review.reviewer_name ? ` · ${review.reviewer_name}` : ""}
            </p>
            {review.history.find((item) => item.action === "submitted")?.note ? (
              <div className="ops-lms-note" role="note" style={{ marginBottom: 14 }}>
                <strong>Creator&apos;s note:</strong> {review.history.find((item) => item.action === "submitted")?.note}
              </div>
            ) : null}
            <LmsReviewActions
              reviewId={review.id}
              status={review.status}
              claimedByMe={review.status === "in_review" && review.reviewer_id === context.user.id}
              blockedReason={blockedReason}
            />
            <h3>Course template check</h3>
            <ul>
              {checklist.map((item) => (
                <li key={item.key} className={item.ok ? "is-ok" : ""}>
                  {item.ok ? <CheckCircle2 aria-hidden="true" /> : <Circle aria-hidden="true" />}
                  <span>
                    <span className="ops:sr-only">{item.ok ? "Met: " : "Not met: "}</span>
                    {item.label}
                    {!item.ok && item.hint ? <small>{item.hint}</small> : null}
                  </span>
                </li>
              ))}
            </ul>
            <h3>History</h3>
            <ol className="ops-lms-history">
              {review.history.map((item, index) => (
                <li key={index}>
                  <strong>{ACTIONS[item.action] ?? item.action}</strong> · {item.by}
                  <small>{lmsDateTime(item.at)}</small>
                  {item.note && item.action !== "submitted" ? <p>{item.note}</p> : null}
                </li>
              ))}
            </ol>
          </aside>
        </div>
      </div>
    </div>
  );
}
