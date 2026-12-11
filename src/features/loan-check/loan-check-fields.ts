/** Check loan eligibility popup: field rules shared by the browser and the server. */
import { CHOOSE_COUNTRY, cleanOption, cleanOptions, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type LoanCheckInput = PopupContact & { aiming: string[]; country: string };

export function validateLoanCheck(raw: Record<string, unknown>): { ok: true; value: LoanCheckInput } | { ok: false; errors: Record<string, string> } {
  const country = cleanOption(raw.country);
  const aiming = cleanOptions(raw.aiming);
  const checked = validateContact(raw, { country: [country, CHOOSE_COUNTRY] });
  return checked.ok ? { ok: true, value: { ...checked.contact, aiming, country } } : checked;
}
