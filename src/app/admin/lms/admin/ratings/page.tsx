import { AdminPageHeader } from "@/components/admin-page-header";
import { pageParam, searchParam } from "@/features/lms/lms-admin-data";
import { LmsAdminRatingsBoard } from "@/features/lms/lms-admin-ratings-board";
import {
  loadAdminRatingCounts,
  loadAdminRatingCourses,
  loadAdminRatingFilters,
  loadAdminRatingListPage,
  loadAdminRatingQueuePage,
  type LmsAdminRatingBoardFilters
} from "@/features/lms/lms-community-data";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pick = <T extends string>(value: string, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const uuid = (value: string) => (UUID.test(value) ? value : null);

export default async function LmsAdminRatingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireLmsMenuPage("lms-admin-ratings");
  const params = await searchParams;
  const [counts, options] = await Promise.all([loadAdminRatingCounts(), loadAdminRatingFilters()]);
  const rating = Number.parseInt(searchParam(params.rating), 10);
  const filters: LmsAdminRatingBoardFilters = {
    tab: pick(searchParam(params.tab), ["approvals", "courses", "reviews"] as const, "approvals"),
    kind: pick(searchParam(params.kind), ["all", "ratings", "replies"] as const, "all"),
    // As OAS: Reviews opens on Reported while there are some.
    filter: pick(searchParam(params.filter), ["all", "reported", "live", "hidden", "rejected", "pending"] as const, counts.reported > 0 ? "reported" : "all"),
    q: searchParam(params.q),
    course: uuid(searchParam(params.course)),
    teacher: uuid(searchParam(params.teacher)),
    rating: rating >= 1 && rating <= 5 ? rating : null,
    page: pageParam(params.page)
  };
  const [queue, courses, reviews] = await Promise.all([
    filters.tab === "approvals" ? loadAdminRatingQueuePage(filters.kind, filters.course, filters.page) : null,
    filters.tab === "courses" ? loadAdminRatingCourses(filters.q, filters.page) : null,
    filters.tab === "reviews" ? loadAdminRatingListPage(filters) : null
  ]);

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Ratings and reviews"
        description="Every course's rating, the reviews behind it, and the replies teachers write. Nothing goes live until the PGS LMS team approves it."
      />
      <LmsAdminRatingsBoard counts={counts} options={options} filters={filters} queue={queue} courses={courses} reviews={reviews} />
    </div>
  );
}
