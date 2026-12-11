/** Rotation documents popup: field rules shared by the browser and the server. */
import { CHOOSE_BEST, cleanOption, validateContact, type PopupContact } from "@/features/popups/popup-contact";

export type RotationDocumentsInput = PopupContact & { describesBest: string };

export function validateRotationDocuments(raw: Record<string, unknown>): { ok: true; value: RotationDocumentsInput } | { ok: false; errors: Record<string, string> } {
  const describesBest = cleanOption(raw.describesBest);
  const checked = validateContact(raw, { describesBest: [describesBest, CHOOSE_BEST] });
  return checked.ok ? { ok: true, value: { ...checked.contact, describesBest } } : checked;
}
