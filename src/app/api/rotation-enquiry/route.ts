import { validateRotationEnquiry } from "@/features/rotation-enquiry/rotation-enquiry-fields";
import { CHOOSE_AGAIN, CHOOSE_BEST } from "@/features/popups/popup-contact";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "rotation-enquiry", (body, hidden) => {
    const checked = validateRotationEnquiry(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, aiming, describesBest, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, aiming, describes_best: describesBest, lead_source: "ROTATION_ENQUIRY", source_page: sourcePage },
      choices: [
        { list: "rotation-aims", picked: aiming, field: "aiming", message: CHOOSE_AGAIN },
        { list: "rotation-best", picked: [describesBest], field: "describesBest", message: CHOOSE_BEST }
      ]
    };
  });
}
