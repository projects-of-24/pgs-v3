import { validateRotationDocuments } from "@/features/rotation-documents/rotation-documents-fields";
import { CHOOSE_BEST } from "@/features/popups/popup-contact";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "rotation-documents", (body, hidden) => {
    const checked = validateRotationDocuments(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, describesBest, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, describes_best: describesBest, lead_source: "ROTATION_DOCUMENTS", source_page: sourcePage },
      choices: [
        { list: "rotation-best", picked: [describesBest], field: "describesBest", message: CHOOSE_BEST }
      ]
    };
  });
}
