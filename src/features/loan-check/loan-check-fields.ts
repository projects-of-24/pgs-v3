/** Check loan eligibility popup: field rules shared by the browser and the server. */
import { CHOOSE_COUNTRY, cleanOption, cleanOptions, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type LoanCheckInput = PopupContact & { aiming: string[]; country: string | null };

/** `hidden`: dropdowns and switches not in the popup (popup-text.ts hiddenChoices): null, or no switches. */
export function validateLoanCheck(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: LoanCheckInput } | { ok: false; errors: Record<string, string> } {
  const country = hidden.includes("country") ? "" : cleanOption(raw.country);
  const aiming = hidden.includes("aiming") ? [] : cleanOptions(raw.aiming);
  const checked = validateContact(raw, { country: [country, CHOOSE_COUNTRY] }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, aiming, country: country || null } } : checked;
}
