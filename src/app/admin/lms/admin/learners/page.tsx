import { AdminPageHeader } from "@/components/admin-page-header";
import { loadLmsPeoplePage, pageParam, searchParam } from "@/features/lms/lms-admin-data";
import { LmsPeopleList } from "@/features/lms/lms-people-list";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

/** Students (OAS People → Students): every PGS student, most recently active first. */
export default async function LmsStudentsPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireLmsMenuPage("lms-admin-learners");
  const params = await searchParams;
  const q = searchParam(params.q);
  const data = await loadLmsPeoplePage("student", q, pageParam(params.page));
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · People"
        title="Students"
        description="Each student is looked after by Super Admin until you pick a support person. The LMS access, posting and purchases locks are saved now and take effect when the learner pages arrive; PGS sign-in is not affected."
      />
      <LmsPeopleList key={`${q}:${data.page}`} kind="student" data={data} query={q} />
    </div>
  );
}
