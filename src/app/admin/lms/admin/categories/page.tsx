import { AdminPageHeader } from "@/components/admin-page-header";
import { LmsCategoriesManager } from "@/features/lms/lms-categories-manager";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { listLmsCategories, listLmsLevels } from "@/features/lms/lms-setup-data";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsCategoriesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireLmsMenuPage("lms-admin-categories");
  const [{ tab }, categories, levels] = await Promise.all([searchParams, listLmsCategories(), listLmsLevels()]);
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Categories"
        description="The lists creators pick from when they build a course, and students filter by."
      />
      <LmsCategoriesManager
        initialCategories={categories}
        initialLevels={levels}
        initialTab={tab === "levels" ? "levels" : "categories"}
      />
    </div>
  );
}
