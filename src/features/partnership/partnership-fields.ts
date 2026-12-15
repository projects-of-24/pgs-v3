/** Partnership enquiry popup: field rules shared by the browser and the server. */
import { cleanOptions, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type PartnershipInput = PopupContact & { aiming: string[] };

/** `hidden`: switches not in the popup (popup-text.ts hiddenChoices): no switches. */
export function validatePartnership(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: PartnershipInput } | { ok: false; errors: Record<string, string> } {
  const checked = validateContact(raw, {}, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, aiming: hidden.includes("aiming") ? [] : cleanOptions(raw.aiming) } } : checked;
}
