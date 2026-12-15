/** Quick Call: the details form's rules (browser and server). Name, email and phone are all needed. */
import { phoneError } from "@/features/join-team/join-team-fields";
import { validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type QuickCallContact = PopupContact & { phone: string };

export function validateQuickCall(raw: Record<string, unknown>): { ok: true; value: QuickCallContact } | { ok: false; errors: Record<string, string> } {
  const checked = validateContact(raw, {});
  const errors: Record<string, string> = checked.ok ? {} : { ...checked.errors };
  // validateContact lets the phone be empty; here it is needed.
  if (!errors.phone && !(typeof raw.phone === "string" && raw.phone.trim())) errors.phone = phoneError("");
  if (!checked.ok || Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { ...checked.contact, phone: checked.contact.phone! } };
}

/** Messages between the popup, the Zoho frame's thank-you page and the server. */
export const QUICK_CALL_BOOKED_MESSAGE = "pgs-quick-call-booked";

/** What GET /api/quick-call/status answers. */
export type QuickCallStatus = { booked: false } | { booked: true; status: string; startTime: string; endTime: string | null; timezone: string | null };
