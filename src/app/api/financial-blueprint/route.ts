import { CHOOSE_STUDY_STAGE, validateFinancialBlueprint } from "@/features/financial-blueprint/financial-blueprint-fields";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "financial-blueprint", (body, hidden) => {
    const checked = validateFinancialBlueprint(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, studyStage, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, study_stage: studyStage, lead_source: "FINANCIAL_BLUEPRINTS", source_page: sourcePage },
      choices: [{ list: "financial-blueprint", picked: [studyStage], field: "studyStage", message: CHOOSE_STUDY_STAGE }]
    };
  });
}
