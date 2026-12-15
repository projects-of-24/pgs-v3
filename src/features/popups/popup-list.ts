/**
 * The website popups as /ops/popups lists them: one page each at /ops/popups/<key>.
 * Server- and client-safe (popup-host.tsx is a client file, so its content cannot be read on the server).
 */
import type { PopupKey } from "./popup-open";
import type { OptionListKey } from "./popup-registry";

export type PopupListing = {
  name: string;
  /** Where a visitor opens it. */
  opensFrom: string;
  /** The dropdown and switch options it shows, in the popup's order. */
  lists: readonly OptionListKey[];
};

export const POPUPS: Record<PopupKey, PopupListing> = {
  scholarship: { name: "Scholarship", opensFrom: "“Let’s Find Your Scholarships” on the Scholarship page", lists: ["country", "course-level"] },
  "join-team": { name: "Join the team", opensFrom: "“Join The Team!” in the footer", lists: ["join-team"] },
  "loan-check": { name: "Loan check", opensFrom: "“Check Your Eligibility” on the Finance page", lists: ["loan-aiming", "country"] },
  "apply-pgs": { name: "Apply with PGS", opensFrom: "“apply with #PGS” on the Scholarship page", lists: ["planning-to-study"] },
  "medical-finance": { name: "Medical finance", opensFrom: "“Request it here” on the USMLE, PLAB and AMC pages", lists: ["medical-prep"] },
  "financial-blueprint": { name: "Financial blueprint", opensFrom: "“Request it here” on the Explore Countries page", lists: ["financial-blueprint"] },
  partnership: { name: "Partnership", opensFrom: "“Partner With Us” on the University Tie-up page", lists: ["partnership-aiming"] },
  "rotation-enquiry": { name: "Rotation enquiry", opensFrom: "“Secure Your Spot Now” on the USMLE Rotation page", lists: ["rotation-aims", "rotation-best"] },
  "rotation-documents": { name: "Rotation documents", opensFrom: "“Request it here” on the USMLE Rotation page", lists: ["rotation-best"] }
};

export const POPUP_KEYS = Object.keys(POPUPS) as PopupKey[];

export function isPopupKey(value: string): value is PopupKey {
  return Object.hasOwn(POPUPS, value);
}
