/** Rotation documents popup: field rules shared by the browser and the server. */
import { CHOOSE_BEST, cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type RotationDocumentsInput = PopupContact & { describesBest: string | null };

/** `hidden`: dropdowns not in the popup (popup-text.ts hiddenChoices); their answer is null. */
export function validateRotationDocuments(raw: Record<string, unknown>, hidden: readonly string[] = []): { ok: true; value: RotationDocumentsInput } | { ok: false; errors: Record<string, string> } {
  const describesBest = hidden.includes("describesBest") ? "" : cleanOption(raw.describesBest);
  const checked = validateContact(raw, { describesBest: [describesBest, CHOOSE_BEST] }, hidden);
  return checked.ok ? { ok: true, value: { ...checked.contact, describesBest: describesBest || null } } : checked;
}
