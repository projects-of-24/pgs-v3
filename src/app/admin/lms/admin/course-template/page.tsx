import { AdminPageHeader } from "@/components/admin-page-header";
import { LmsCourseTemplateForm } from "@/features/lms/lms-course-template-form";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { loadLmsCourseTemplate } from "@/features/lms/lms-setup-data";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsCourseTemplatePage() {
  await requireLmsMenuPage("lms-admin-template");
  const { updated_at: updatedAt, ...template } = await loadLmsCourseTemplate();
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Course template"
        description="The rules every course must meet before a creator can send it for review. Every save is in the LMS audit log."
      />
      <LmsCourseTemplateForm initial={template} updatedAt={updatedAt} />
    </div>
  );
}
