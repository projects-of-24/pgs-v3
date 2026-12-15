/** Medical pathway finance popup: field rules shared by the browser and the server. */
import { cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type MedicalFinanceInput = PopupContact & { prepStage: string | null };

export const CHOOSE_PREP_STAGE = "Choose what describes you best.";

/** `hidden`: dropdowns not in the popup (popup-text.ts hiddenChoices); their answer is null. */
export function validateMedicalFinance(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: MedicalFinanceInput } | { ok: false; errors: Record<string, string> } {
  const prepStage = hidden.includes("prepStage") ? "" : cleanOption(raw.prepStage);
  const checked = validateContact(raw, { prepStage: [prepStage, CHOOSE_PREP_STAGE] }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, prepStage: prepStage || null } } : checked;
}
