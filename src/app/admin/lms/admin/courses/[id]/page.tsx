import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { LmsCourseStatusActions } from "@/features/lms/lms-admin-widgets";
import { loadLmsCourseDetail, loadLmsCourseOptions, loadLmsPreviewFacts } from "@/features/lms/lms-course-data";
import { LmsCoursePreview } from "@/features/lms/lms-course-preview";
import { courseStateLabel, courseStateTone } from "@/features/lms/lms-course-types";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One course for the LMS team: the live version, or the creator's draft with ?version=draft. */
export default async function LmsAdminCoursePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  await requireLmsMenuPage("lms-admin-courses");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const wantDraft = (await searchParams).version === "draft";
  const course = await loadLmsCourseDetail(id, { live: !wantDraft });
  if (!course) notFound();
  const [options, facts] = await Promise.all([loadLmsCourseOptions(course.category_id), loadLmsPreviewFacts(course.id)]);
  const category = options.categories.find((option) => option.id === course.category_id)?.name.replace(/ \(hidden\)$/, "");
  const level = options.levels.find((option) => option.id === course.level_id)?.name;
  const hasBoth = Boolean(course.live_version_no && course.draft_status);
  const showingDraft = course.version_status !== "published";

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Course management"
        title={course.title}
        description={`Showing version ${course.version_no} (${showingDraft ? "the creator's draft" : "live"}).`}
        actions={
          <Link href="/ops/lms/admin/courses" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
            Back to courses
          </Link>
        }
      />
      <div className="ops-lms">
        <div className="ops-lms-card ops-lms-admin-bar">
          <span className={`ops-lms-chip ops-lms-chip--status-${courseStateTone(course)}`}>{courseStateLabel(course)}</span>
          {hasBoth ? (
            <Link className="ops-lms-link" href={showingDraft ? `/ops/lms/admin/courses/${course.id}` : `/ops/lms/admin/courses/${course.id}?version=draft`}>
              {showingDraft ? "Show the live version" : "Show the creator's draft"}
            </Link>
          ) : null}
          <span style={{ marginLeft: "auto" }}>
            <LmsCourseStatusActions courseId={course.id} title={course.title} status={course.status} />
          </span>
        </div>
        <LmsCoursePreview course={course} category={category} level={level} facts={facts} inspect />
      </div>
    </div>
  );
}
