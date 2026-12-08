import { AdminPageHeader } from "@/components/admin-page-header";
import { listLmsPublishedCourses, loadLmsAccessPage, searchParam } from "@/features/lms/lms-admin-data";
import { LmsCourseAccess } from "@/features/lms/lms-course-access";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsCourseAccessPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireLmsMenuPage("lms-admin-access");
  const params = await searchParams;
  const q = searchParam(params.q);
  const page = Math.max(1, Number.parseInt(searchParam(params.page), 10) || 1);
  const [courses, list] = await Promise.all([listLmsPublishedCourses(), loadLmsAccessPage(q, page)]);
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · People"
        title="Course access"
        description="Give or remove access for support cases. A reason is required, it's audited, and it never counts as a sale."
      />
      <LmsCourseAccess courses={courses} rows={list.rows ?? []} total={Number(list.total ?? 0)} page={Number(list.page ?? page)} q={q} />
    </div>
  );
}
