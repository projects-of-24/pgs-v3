/** Apply with PGS popup: field rules shared by the browser and the server. */
import { cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type ApplyPgsInput = PopupContact & { planningToStudy: string | null };

export const CHOOSE_STUDY_PLAN = "Choose what you are planning to study.";

/** `hidden`: dropdowns not in the popup (popup-text.ts hiddenChoices); their answer is null. */
export function validateApplyPgs(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: ApplyPgsInput } | { ok: false; errors: Record<string, string> } {
  const planningToStudy = hidden.includes("planningToStudy") ? "" : cleanOption(raw.planningToStudy);
  const checked = validateContact(raw, { planningToStudy: [planningToStudy, CHOOSE_STUDY_PLAN] }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, planningToStudy: planningToStudy || null } } : checked;
}
