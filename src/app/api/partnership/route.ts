import { validatePartnership } from "@/features/partnership/partnership-fields";
import { CHOOSE_AGAIN } from "@/features/popups/popup-contact";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "partnership", (body, hidden) => {
    const checked = validatePartnership(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, aiming, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, aiming, lead_source: "PARTNERSHIP_ENQUIRY", source_page: sourcePage },
      choices: [
        { list: "partnership-aiming", picked: aiming, field: "aiming", message: CHOOSE_AGAIN }
      ]
    };
  });
}
