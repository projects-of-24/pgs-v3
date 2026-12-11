/** The website popups. Their content is in popup-host.tsx. */
export type PopupKey = "join-team" | "loan-check" | "apply-pgs" | "scholarship" | "medical-finance" | "financial-blueprint" | "partnership" | "rotation-enquiry" | "rotation-documents";

export const POPUP_OPEN_EVENT = "pgs:popup-open";

/** Open a website popup from any button: onClick={() => openPopup("join-team")}. */
export function openPopup(key: PopupKey) {
  window.dispatchEvent(new CustomEvent<PopupKey>(POPUP_OPEN_EVENT, { detail: key }));
}
