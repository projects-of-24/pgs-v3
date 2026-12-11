/** Medical pathway finance popup: field rules shared by the browser and the server. */
import { cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type MedicalFinanceInput = PopupContact & { prepStage: string };

export const CHOOSE_PREP_STAGE = "Choose what describes you best.";

export function validateMedicalFinance(raw: Record<string, unknown>): { ok: true; value: MedicalFinanceInput } | { ok: false; errors: Record<string, string> } {
  const prepStage = cleanOption(raw.prepStage);
  const checked = validateContact(raw, { prepStage: [prepStage, CHOOSE_PREP_STAGE] });
  return checked.ok ? { ok: true, value: { ...checked.contact, prepStage } } : checked;
}
