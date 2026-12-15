import { validateLoanCheck } from "@/features/loan-check/loan-check-fields";
import { CHOOSE_AGAIN, CHOOSE_COUNTRY } from "@/features/popups/popup-contact";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "loan-check", (body, hidden) => {
    const checked = validateLoanCheck(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, aiming, country, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, aiming, country, lead_source: "LOAN", source_page: sourcePage },
      choices: [
        { list: "loan-aiming", picked: aiming, field: "aiming", message: CHOOSE_AGAIN },
        { list: "country", picked: [country], field: "country", message: CHOOSE_COUNTRY }
      ]
    };
  });
}
