/** Name, email, optional phone and source page: the rules the popups share, in the browser and on the server. */
import { emailError, nameError, phoneError } from "@/features/join-team/join-team-fields";
import { cleanOptionLabel, OPTION_MAX_LENGTH } from "./popup-registry";

/** phone is null when left empty. */
export type PopupContact = { name: string; email: string; phone: string | null; sourcePage: string };

export const CHOOSE_COUNTRY = "Choose a country.";
export const CHOOSE_AGAIN = "Please choose again.";
export const CHOOSE_BEST = "Choose what describes you best.";

const text = (value: unknown, max: number) => cleanOptionLabel(value).slice(0, max);

export const cleanOption = (value: unknown) => text(value, OPTION_MAX_LENGTH);

const MAX_PICKED = 30;

/** The switches left on. */
export const cleanOptions = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.slice(0, MAX_PICKED).map(cleanOption).filter(Boolean))] : [];

/**
 * `choices` are the dropdowns: field name → [the picked option, the message when it is empty].
 * `hidden`: dropdowns a Super Admin took out of the popup (popup-text.ts hiddenChoices): not asked, so not needed;
 * and name, email, phone for a logged-in student (from the account).
 */
export function validateContact(
  raw: Record<string, unknown>,
  choices: Record<string, [picked: string, message: string]>,
  hidden: readonly string[] = []
): { ok: true; contact: PopupContact } | { ok: false; errors: Record<string, string> } {
  const name = text(raw.name, 120);
  const email = text(raw.email, 254).toLowerCase();
  const phone = text(raw.phone, 32);
  const sourcePage = text(raw.sourcePage, 120).replace(/[^\w\-/.?=&#%]/g, "") || "unknown";
  // Name, email or phone in `hidden` come from a logged-in student's account: no form rule.
  const typed = (field: string) => !hidden.includes(field);
  const problems: Record<string, string> = {
    name: typed("name") ? nameError(name) : "",
    email: typed("email") ? emailError(email) : "",
    phone: phone && typed("phone") ? phoneError(phone) : ""
  };
  for (const [field, [picked, message]] of Object.entries(choices)) problems[field] = picked || hidden.includes(field) ? "" : message;
  const errors = Object.fromEntries(Object.entries(problems).filter(([, message]) => message));
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, contact: { name, email, phone: phone || null, sourcePage } };
}
