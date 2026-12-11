/** Rotation enquiry popup: field rules shared by the browser and the server. */
import { CHOOSE_BEST, cleanOption, cleanOptions, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type RotationEnquiryInput = PopupContact & { aiming: string[]; describesBest: string };

export function validateRotationEnquiry(raw: Record<string, unknown>): { ok: true; value: RotationEnquiryInput } | { ok: false; errors: Record<string, string> } {
  const describesBest = cleanOption(raw.describesBest);
  const checked = validateContact(raw, { describesBest: [describesBest, CHOOSE_BEST] });
  return checked.ok ? { ok: true, value: { ...checked.contact, aiming: cleanOptions(raw.aiming), describesBest } } : checked;
}
