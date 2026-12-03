import { AdminPageHeader } from "@/components/admin-page-header";
import { pageParam, searchParam } from "@/features/lms/lms-admin-data";
import { loadDiscussionBoard, loadDiscussionOverview } from "@/features/lms/lms-community-data";
import { LmsDiscussionsBoard, type LmsBoardFilters } from "@/features/lms/lms-discussions-board";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidParam = (value: string | undefined) => (UUID.test(searchParam(value)) ? searchParam(value) : "");

type Params = { status?: string; course?: string; student?: string; q?: string; sort?: string; view?: string; page?: string };

/** Discussions, as OAS Creator Studio → Discussions: tiles, views, filters, questions with replies. */
export default async function LmsTeachDiscussionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireLmsMenuPage("lms-teach-discussions");
  const params = await searchParams;
  const filters: LmsBoardFilters = {
    status: ["waiting", "answered", "closed", "any"].includes(params.status ?? "") ? (params.status as string) : "waiting",
    course: uuidParam(params.course),
    student: uuidParam(params.student),
    q: searchParam(params.q),
    sort: params.sort === "oldest" ? "oldest" : "newest",
    view: ["course", "lesson", "student"].includes(params.view ?? "") ? (params.view as LmsBoardFilters["view"]) : "overall"
  };
  const page = pageParam(params.page);
  const [overview, board] = await Promise.all([
    loadDiscussionOverview(),
    loadDiscussionBoard({ ...filters, group: filters.view === "overall" ? "" : filters.view, page })
  ]);

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator)"
        title="Discussions"
        description="Questions students ask under your courses and lessons. A question counts as answered once you reply. Comments and reviews live in Ratings and reviews."
      />
      <LmsDiscussionsBoard key={JSON.stringify({ ...filters, page })} overview={overview} board={board} filters={filters} />
    </div>
  );
}
