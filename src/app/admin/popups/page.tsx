import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { listPopupOptions } from "@/lib/popups-server";
import { getStaffContext } from "@/lib/staff-auth";
import { PopupOptionsCard } from "@/features/popups/popup-options-card";
import { OPTION_LIST_KEYS, OPTION_LISTS } from "@/features/popups/popup-registry";
import "@/features/lms/lms-admin.css";
import "@/features/popups/popup-admin.css";

export const dynamic = "force-dynamic";

export default async function PopupsPage() {
  const context = await getStaffContext();
  if (!context?.roles.includes("super_admin")) notFound();
  const popups = await Promise.all(OPTION_LIST_KEYS.map(async (key) => ({ key, options: await listPopupOptions(key) })));
  return (
    <main className="ops-page">
      <AdminPageHeader
        eyebrow="Super Admin"
        title="Popups"
        description="The dropdown options visitors see in each website popup. Changes show the next time a visitor opens the popup."
      />
      <div className="ops-lms ops-popup-grid">
        {popups.map(({ key, options }) => (
          <PopupOptionsCard key={key} popupKey={key} popup={OPTION_LISTS[key]} initial={options} />
        ))}
      </div>
    </main>
  );
}
