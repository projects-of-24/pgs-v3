import { AdminPageHeader } from "@/components/admin-page-header";
import { loadLmsPeoplePage, pageParam, searchParam } from "@/features/lms/lms-admin-data";
import { LmsPeopleList } from "@/features/lms/lms-people-list";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

/** Teachers (OAS People → Teachers): staff with My courses, or who have made a course. */
export default async function LmsTeachersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireLmsMenuPage("lms-admin-creators");
  const params = await searchParams;
  const q = searchParam(params.q);
  const data = await loadLmsPeoplePage("teacher", q, pageParam(params.page));
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · People"
        title="Teachers"
        description="Each teacher is looked after by Super Admin until you pick a support person, who then gets their new Help and support tickets. Locking LMS access takes away their LMS (Creator) menus at once; the rest of PGS is not affected. Locking course creation turns off New course and Duplicate for them. The new sales lock takes effect when sales arrive."
      />
      <LmsPeopleList key={`${q}:${data.page}`} kind="teacher" data={data} query={q} />
    </div>
  );
}
