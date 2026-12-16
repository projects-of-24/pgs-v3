import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPopupTextForAdmin, loadQuickCallTextForAdmin } from "@/lib/popup-text-server";
import { getStaffContext } from "@/lib/staff-auth";
import { PopupPreviewFrame } from "@/features/popups/popup-preview-frame";
import { hasPopupText, isAudience } from "@/features/popups/popup-text";
import { isQuickCall } from "@/features/popups/quick-call-text";
import { QuickCallPreviewFrame } from "@/features/quick-call/quick-call-preview-frame";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Popup preview", robots: { index: false, follow: false } };

/** The real popup inside the Super Admin editor's frame (/ops/popups). The editor sends the words as they are typed. */
export default async function PopupPreviewPage({ params, searchParams }: {
  params: Promise<{ popup: string }>;
  searchParams: Promise<{ audience?: string | string[] }>;
}) {
  const { popup } = await params;
  const asked = (await searchParams).audience;
  const audience = isAudience(asked) ? asked : "anonymous";
  const context = await getStaffContext();
  if (!context?.roles.includes("super_admin")) notFound();
  if (isQuickCall(popup)) {
    const { text, shown } = await loadQuickCallTextForAdmin(audience, popup);
    return <QuickCallPreviewFrame popup={popup} audience={audience} initial={{ text, shown }} />;
  }
  if (!hasPopupText(popup)) notFound();
  const { text, shown } = await loadPopupTextForAdmin(popup, audience);
  return <PopupPreviewFrame popup={popup} audience={audience} initial={{ text, shown }} />;
}
