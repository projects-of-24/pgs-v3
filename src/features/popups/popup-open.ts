/** The website popups. Their content is in popup-host.tsx. */
export type PopupKey = "join-team" | "loan-check" | "apply-pgs" | "scholarship" | "medical-finance" | "financial-blueprint" | "partnership" | "rotation-enquiry" | "rotation-documents";

/** Every popup a button can open: the form popups, and the call popups (their own screens, src/features/quick-call). */
export type OpenablePopup = PopupKey | "quick-call" | "scholarship-call" | "premium-journey-call" | "schedule-now-call" | "feed-book-appointment";

export const POPUP_OPEN_EVENT = "pgs:popup-open";

/** Open a website popup from any button: onClick={() => openPopup("join-team")}. */
export function openPopup(key: OpenablePopup) {
  window.dispatchEvent(new CustomEvent<OpenablePopup>(POPUP_OPEN_EVENT, { detail: key }));
}
