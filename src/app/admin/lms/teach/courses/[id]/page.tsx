import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { isMyLmsCourse, loadLmsCourseDetail, loadLmsCourseOptions } from "@/features/lms/lms-course-data";
import { LmsCourseEditor } from "@/features/lms/lms-course-editor";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { loadLmsCourseTemplate } from "@/features/lms/lms-setup-data";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LmsCourseEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireLmsMenuPage("lms-teach-courses");
  const { id } = await params;
  if (!UUID.test(id) || !(await isMyLmsCourse(id, context.user.id))) notFound();
  const course = await loadLmsCourseDetail(id);
  if (!course) notFound();
  const [options, { updated_at: _updatedAt, ...template }] = await Promise.all([
    loadLmsCourseOptions(course.category_id),
    loadLmsCourseTemplate()
  ]);
  void _updatedAt;
  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow="LMS (Creator) · My courses" title="Edit course" description="Changes save to your draft. Learners see nothing until the course is reviewed and published." />
      <LmsCourseEditor key={course.id} initial={course} template={template} categories={options.categories} levels={options.levels} />
    </div>
  );
}
