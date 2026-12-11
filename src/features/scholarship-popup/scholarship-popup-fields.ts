/** Scholarships await popup: field rules shared by the browser and the server. */
import { CHOOSE_COUNTRY, cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type ScholarshipInput = PopupContact & { country: string; courseLevel: string };

export const CHOOSE_COURSE_LEVEL = "Choose a course level.";

export function validateScholarship(raw: Record<string, unknown>): { ok: true; value: ScholarshipInput } | { ok: false; errors: Record<string, string> } {
  const country = cleanOption(raw.country);
  const courseLevel = cleanOption(raw.courseLevel);
  const checked = validateContact(raw, { country: [country, CHOOSE_COUNTRY], courseLevel: [courseLevel, CHOOSE_COURSE_LEVEL] });
  return checked.ok ? { ok: true, value: { ...checked.contact, country, courseLevel } } : checked;
}
