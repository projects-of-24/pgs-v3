/** Financial blueprint popup: field rules shared by the browser and the server. */
import { cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type FinancialBlueprintInput = PopupContact & { studyStage: string | null };

export const CHOOSE_STUDY_STAGE = "Choose what describes you best.";

/** `hidden`: dropdowns not in the popup (popup-text.ts hiddenChoices); their answer is null. */
export function validateFinancialBlueprint(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: FinancialBlueprintInput } | { ok: false; errors: Record<string, string> } {
  const studyStage = hidden.includes("studyStage") ? "" : cleanOption(raw.studyStage);
  const checked = validateContact(raw, { studyStage: [studyStage, CHOOSE_STUDY_STAGE] }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, studyStage: studyStage || null } } : checked;
}
