import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { loadPopupTextForAdmin, loadQuickCallTextForAdmin } from "@/lib/popup-text-server";
import { listPopupOptions } from "@/lib/popups-server";
import { staffWithOpsMenu } from "@/lib/ops-menus-server";
import { isPopupKey, POPUPS } from "@/features/popups/popup-list";
import { PopupAudienceNav, PopupNav } from "@/features/popups/popup-nav";
import { PopupOptionsCard } from "@/features/popups/popup-options-card";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { PopupTextCard } from "@/features/popups/popup-text-card";
import { AUDIENCES, isAudience, optionListsIn, POPUP_TEXT } from "@/features/popups/popup-text";
import { CALL_POPUP_NAMES, isQuickCall, type QuickCallKey } from "@/features/popups/quick-call-text";
import "@/features/lms/lms-admin.css";
import "@/features/popups/popup-admin.css";

export const dynamic = "force-dynamic";

/** Where each call popup opens from. All book the same Zoho Bookings consultation. */
const CALL_POPUP_WHERE: Record<QuickCallKey, string> = {
  "quick-call": "Opens from “Set Up a Quick Call” on the Premium, USMLE, PLAB, AMC, non-medical and Explore Countries pages, and from “Book a free 15min clarity call” in the other popups.",
  "scholarship-call": "Opens from “Book Your Free Scholarship Call” on the Scholarship page. The same screens and Zoho calendar as Quick call; its leads are saved as SCHOLARSHIP CALL.",
  "premium-journey-call": "Opens from “Start Your #purplePremium Journey” on the Non-Medical Premium page. The same screens and Zoho calendar as Quick call; its leads are saved as PREMIUM JOURNEY QUICK CALL.",
  "feed-book-appointment": "Opens from “Book Your Appointment today” in the #helpHub card on the student Feed (not shown to Premium students). The same screens and Zoho calendar as Quick call; its leads are saved as FEED BOOK APPOINTMENT.",
  "schedule-now-call": "Opens from “Schedule Now” in the Meet + Greet card (“Got questions about #purplePremium?”) on the USMLE, PLAB, AMC and non-medical Premium pages. The same screens and Zoho calendar as Quick call; its leads are saved as SCHEDULE NOW CALL."
};

/** Who sees which call popup screens. */
const QUICK_CALL_HELP = {
  anonymous: "Visitors who are not logged in: they type their name, email and phone, then pick a time in the calendar.",
  standard: "Logged-in students: no form (details come from their profile). They go straight to “ready to book”, then the calendar.",
  premium: "Premium students: no booking. They see “You’re already in Premium” and are asked to contact their admin."
} as const;

/**
 * /ops/popups/<popup>?audience=: one popup's words for one audience (not logged in, Standard, Premium),
 * with a live preview, and its dropdown options (the same for every audience).
 */
export default async function PopupPage({ params, searchParams }: {
  params: Promise<{ popup: string }>;
  searchParams: Promise<{ audience?: string | string[] }>;
}) {
  if (!(await staffWithOpsMenu("ops-popups"))) notFound();
  const { popup } = await params;
  const asked = (await searchParams).audience;
  const audience = isAudience(asked) ? asked : "anonymous";
  if (isQuickCall(popup)) {
    const words = await loadQuickCallTextForAdmin(audience, popup);
    return (
      <main className="ops-page">
        <AdminPageHeader eyebrow="Super Admin · Popups" title={CALL_POPUP_NAMES[popup]} description={CALL_POPUP_WHERE[popup]} />
        <PopupNav current={popup} audience={audience} />
        <PopupAudienceNav popup={popup} current={audience} />
        <p className="ops-popup-audience__help">{QUICK_CALL_HELP[audience]}</p>
        <div className="ops-lms ops-popup-wide">
          <PopupTextCard key={`${popup}-${audience}`} popup={popup} audience={audience} initial={{ text: words.text, shown: words.shown }} updatedAt={words.updatedAt} lists={{}} />
        </div>
      </main>
    );
  }
  if (!isPopupKey(popup)) notFound();
  const listing = POPUPS[popup];
  const [lists, words] = await Promise.all([
    Promise.all(listing.lists.map(async (key) => ({ key, options: await listPopupOptions(key) }))),
    POPUP_TEXT[popup] ? loadPopupTextForAdmin(popup, audience) : null
  ]);
  const options = Object.fromEntries(lists.map(({ key, options }) => [key, options]));
  // Lists shown inside the words card are not shown again on their own.
  const inText = new Set(optionListsIn(popup));
  const separate = lists.filter(({ key }) => !inText.has(key));
  return (
    <main className="ops-page">
      <AdminPageHeader eyebrow="Super Admin · Popups" title={listing.name} description={`Opens from ${listing.opensFrom}.`} />
      <PopupNav current={popup} audience={audience} />
      <PopupAudienceNav popup={popup} current={audience} />
      <p className="ops-popup-audience__help">{AUDIENCES[audience].help}</p>
      <div className="ops-lms ops-popup-wide">
        {words ? (
          <PopupTextCard key={audience} popup={popup} audience={audience} initial={{ text: words.text, shown: words.shown }} updatedAt={words.updatedAt} lists={options} />
        ) : (
          <p className="ops-popup-soon">Changing this popup’s words comes next, after the Scholarship popup passes QC. Its dropdown options can be changed below.</p>
        )}
      </div>
      {separate.length ? (
        <div className="ops-lms ops-popup-grid ops-popup-wide">
          {separate.map(({ key, options }) => (
            <PopupOptionsCard key={key} popupKey={key} popup={OPTION_LISTS[key]} initial={options} />
          ))}
        </div>
      ) : null}
    </main>
  );
}
