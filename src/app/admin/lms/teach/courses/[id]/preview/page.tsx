import Link from "next/link";
import { notFound } from "next/navigation";
import { isMyLmsCourse, loadLmsCourseDetail, loadLmsCourseOptions, loadLmsPreviewFacts } from "@/features/lms/lms-course-data";
import { LmsCoursePreview } from "@/features/lms/lms-course-preview";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The creator's course as students will see it (OAS CoursePreviewPage). Read-only. */
export default async function LmsCoursePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireLmsMenuPage("lms-teach-courses");
  const { id } = await params;
  if (!UUID.test(id) || !(await isMyLmsCourse(id, context.user.id))) notFound();
  const [course, facts] = await Promise.all([loadLmsCourseDetail(id), loadLmsPreviewFacts(id)]);
  if (!course) notFound();
  const options = await loadLmsCourseOptions(course.category_id);
  const category = options.categories.find((option) => option.id === course.category_id)?.name.replace(/ \(hidden\)$/, "");
  const level = options.levels.find((option) => option.id === course.level_id)?.name;
  const privateDraft = !course.is_published_before && course.status !== "published";

  return (
    <div className="ops-page ops-lms-preview-page">
      <Link href={`/ops/lms/teach/courses/${course.id}`} className="ops-lms-back">
        ← Back to editing
      </Link>
      <p className="ops-lms-preview-note" role="note">
        <strong>Preview.</strong> This is how students will see your course{privateDraft ? "; it's a private draft, so nobody else can yet" : ""}.
      </p>
      <h1 className="ops-lms-sr">Preview of {course.title}</h1>
      <LmsCoursePreview course={course} category={category} level={level} facts={facts} />
    </div>
  );
}

