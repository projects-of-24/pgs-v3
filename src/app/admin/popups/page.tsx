import { notFound, redirect } from "next/navigation";
import { getStaffContext } from "@/lib/staff-auth";
import { POPUP_KEYS } from "@/features/popups/popup-list";

export const dynamic = "force-dynamic";

/** /ops/popups: opens the first popup (Scholarship). Each popup has its own page (./[popup]/page.tsx) with the buttons for the others. */
export default async function PopupsPage() {
  const context = await getStaffContext();
  if (!context?.roles.includes("super_admin")) notFound();
  redirect(`/ops/popups/${POPUP_KEYS[0]}`);
}
