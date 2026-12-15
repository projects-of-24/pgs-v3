/** Rotation enquiry popup: field rules shared by the browser and the server. */
import { CHOOSE_BEST, cleanOption, cleanOptions, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type RotationEnquiryInput = PopupContact & { aiming: string[]; describesBest: string | null };

/** `hidden`: dropdowns and switches not in the popup (popup-text.ts hiddenChoices): null, or no switches. */
export function validateRotationEnquiry(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: RotationEnquiryInput } | { ok: false; errors: Record<string, string> } {
  const describesBest = hidden.includes("describesBest") ? "" : cleanOption(raw.describesBest);
  const checked = validateContact(raw, { describesBest: [describesBest, CHOOSE_BEST] }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, aiming: hidden.includes("aiming") ? [] : cleanOptions(raw.aiming), describesBest: describesBest || null } } : checked;
}
