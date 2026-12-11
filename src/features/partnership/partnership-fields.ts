/** Partnership enquiry popup: field rules shared by the browser and the server. */
import { cleanOptions, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type PartnershipInput = PopupContact & { aiming: string[] };

export function validatePartnership(raw: Record<string, unknown>): { ok: true; value: PartnershipInput } | { ok: false; errors: Record<string, string> } {
  const checked = validateContact(raw, {});
  return checked.ok ? { ok: true, value: { ...checked.contact, aiming: cleanOptions(raw.aiming) } } : checked;
}
