/** Apply with PGS popup: field rules shared by the browser and the server. */
import { cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type ApplyPgsInput = PopupContact & { planningToStudy: string };

export const CHOOSE_STUDY_PLAN = "Choose what you are planning to study.";

export function validateApplyPgs(raw: Record<string, unknown>): { ok: true; value: ApplyPgsInput } | { ok: false; errors: Record<string, string> } {
  const planningToStudy = cleanOption(raw.planningToStudy);
  const checked = validateContact(raw, { planningToStudy: [planningToStudy, CHOOSE_STUDY_PLAN] });
  return checked.ok ? { ok: true, value: { ...checked.contact, planningToStudy } } : checked;
}
