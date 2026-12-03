import { AdminPageHeader } from "@/components/admin-page-header";
import { pageParam, searchParam } from "@/features/lms/lms-admin-data";
import { loadRatingBoardOverview, loadRatingBoardPage, type LmsRatingBoardFilters } from "@/features/lms/lms-community-data";
import { LmsRatingsBoard } from "@/features/lms/lms-ratings-board";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pick = <T extends string>(value: string, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

export default async function LmsTeachRatingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireLmsMenuPage("lms-teach-ratings");
  const params = await searchParams;
  const course = searchParam(params.course);
  const filters: LmsRatingBoardFilters = {
    view: pick(searchParam(params.view), ["all", "attention"] as const, "all"),
    course: UUID.test(course) ? course : null,
    q: searchParam(params.q),
    reply: pick(searchParam(params.reply), ["any", "replied", "not_replied"] as const, "any"),
    sort: pick(searchParam(params.sort), ["newest", "oldest", "lowest", "highest"] as const, "newest"),
    page: pageParam(params.page)
  };
  const [overview, reviews] = await Promise.all([loadRatingBoardOverview(), loadRatingBoardPage(filters)]);

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator)"
        title="Ratings and reviews"
        description="Pick a course to see its rating, what's moving it, and the reviews that need you. Only verified students can review, and the PGS LMS team approves every review and reply before it goes live."
      />
      <LmsRatingsBoard overview={overview} reviews={reviews} filters={filters} />
    </div>
  );
}
