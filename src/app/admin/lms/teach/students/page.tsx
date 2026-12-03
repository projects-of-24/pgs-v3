import { AdminPageHeader } from "@/components/admin-page-header";
import { pageParam, searchParam } from "@/features/lms/lms-admin-data";
import { loadLmsStudentsCourses, loadLmsStudentsList, loadLmsStudentsOverview, type LmsJoinedBy, type LmsStudentsFilters } from "@/features/lms/lms-dashboard-data";
import { LmsMyStudents } from "@/features/lms/lms-my-students";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOINED: LmsJoinedBy[] = ["purchase", "free", "given"];
const SORTS: LmsStudentsFilters["sort"][] = ["joined", "active", "name"];

type Params = Record<string, string | string[] | undefined>;

export default async function LmsMyStudentsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireLmsMenuPage("lms-teach-students");
  const params = await searchParams;
  const course = searchParam(params.course);
  const joined = searchParam(params.joined) as LmsJoinedBy;
  const sort = searchParam(params.sort) as LmsStudentsFilters["sort"];
  const filters: LmsStudentsFilters = {
    q: searchParam(params.q),
    course: UUID.test(course) ? course : null,
    joined: JOINED.includes(joined) ? joined : null,
    sort: SORTS.includes(sort) ? sort : "joined",
    page: pageParam(params.page)
  };
  const coursePage = pageParam(params.cpage);
  const [overview, courses, students] = await Promise.all([loadLmsStudentsOverview(), loadLmsStudentsCourses(coursePage), loadLmsStudentsList(filters)]);

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator)"
        title="My students"
        description="How your students are doing across all your courses: who's learning, who's stuck, and who finished."
      />
      <LmsMyStudents overview={overview} courses={courses} students={students} filters={filters} />
    </div>
  );
}
