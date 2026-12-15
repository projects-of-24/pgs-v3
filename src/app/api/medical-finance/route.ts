import { CHOOSE_PREP_STAGE, validateMedicalFinance } from "@/features/medical-finance/medical-finance-fields";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "medical-finance", (body, hidden) => {
    const checked = validateMedicalFinance(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, prepStage, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, prep_stage: prepStage, lead_source: "MEDICAL_PATHWAY_FINANCE", source_page: sourcePage },
      choices: [{ list: "medical-prep", picked: [prepStage], field: "prepStage", message: CHOOSE_PREP_STAGE }]
    };
  });
}
