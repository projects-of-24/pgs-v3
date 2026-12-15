/** Scholarships await popup: field rules shared by the browser and the server. */
import { CHOOSE_COUNTRY, cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

/** A dropdown a Super Admin hid is not asked: its answer is null. */
export type ScholarshipInput = PopupContact & { country: string | null; courseLevel: string | null };

export const CHOOSE_COURSE_LEVEL = "Choose a course level.";

/** `hidden`: the dropdowns not in the popup (popup-text.ts hiddenChoices). */
export function validateScholarship(
  raw: Record<string, unknown>,
  hidden: readonly string[] = []
): { ok: true; value: ScholarshipInput } | { ok: false; errors: Record<string, string> } {
  const asks = { country: !hidden.includes("country"), courseLevel: !hidden.includes("courseLevel") };
  const country = asks.country ? cleanOption(raw.country) : "";
  const courseLevel = asks.courseLevel ? cleanOption(raw.courseLevel) : "";
  const checked = validateContact(raw, {
    ...(asks.country ? { country: [country, CHOOSE_COUNTRY] as [string, string] } : {}),
    ...(asks.courseLevel ? { courseLevel: [courseLevel, CHOOSE_COURSE_LEVEL] as [string, string] } : {})
  }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, country: country || null, courseLevel: courseLevel || null } } : checked;
}
