/** Financial blueprint popup: field rules shared by the browser and the server. */
import { cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type FinancialBlueprintInput = PopupContact & { studyStage: string };

export const CHOOSE_STUDY_STAGE = "Choose what describes you best.";

export function validateFinancialBlueprint(raw: Record<string, unknown>): { ok: true; value: FinancialBlueprintInput } | { ok: false; errors: Record<string, string> } {
  const studyStage = cleanOption(raw.studyStage);
  const checked = validateContact(raw, { studyStage: [studyStage, CHOOSE_STUDY_STAGE] });
  return checked.ok ? { ok: true, value: { ...checked.contact, studyStage } } : checked;
}
