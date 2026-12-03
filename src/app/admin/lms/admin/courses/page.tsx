import { AdminPageHeader } from "@/components/admin-page-header";
import { loadLmsCourseBoard, pageParam, searchParam, type LmsCourseBoardFilters } from "@/features/lms/lms-admin-data";
import { LmsCourseBoardView } from "@/features/lms/lms-course-board";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pick = <T extends string>(value: string, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const uuid = (value: string) => (UUID.test(value) ? value : null);

export default async function LmsCourseManagementPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireLmsMenuPage("lms-admin-courses");
  const params = await searchParams;
  const filters: LmsCourseBoardFilters = {
    q: searchParam(params.q),
    price: pick(searchParam(params.price), ["", "free", "paid"] as const, ""),
    status: pick(searchParam(params.status), ["", "published", "pending_review", "changes_requested", "draft", "archived"] as const, ""),
    teacher: uuid(searchParam(params.teacher)),
    category: uuid(searchParam(params.category)),
    level: uuid(searchParam(params.level)),
    sort: pick(searchParam(params.sort), ["newest", "updated", "title"] as const, "newest"),
    page: pageParam(params.page)
  };
  const board = await loadLmsCourseBoard(filters);

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Course management"
        description="Every course on PGS, drafts included. Search, filter and sort to find a course."
      />
      <LmsCourseBoardView board={board} filters={filters} />
    </div>
  );
}
