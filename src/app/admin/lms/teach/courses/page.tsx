import { AdminPageHeader } from "@/components/admin-page-header";
import { listMyLmsCourseCards, loadMyLmsCreationLock } from "@/features/lms/lms-course-data";
import { LmsMyCourses } from "@/features/lms/lms-my-courses";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsMyCoursesPage() {
  await requireLmsMenuPage("lms-teach-courses");
  const [courses, creationLocked] = await Promise.all([listMyLmsCourseCards(), loadMyLmsCreationLock()]);
  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow="LMS (Creator)" title="My courses" description="Everything you teach on the PGS LMS: open a course to build it, preview it as learners see it, or duplicate it." />
      <LmsMyCourses courses={courses} creationLocked={creationLocked} />
    </div>
  );
}
