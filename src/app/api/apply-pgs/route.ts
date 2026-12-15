import { CHOOSE_STUDY_PLAN, validateApplyPgs } from "@/features/apply-pgs/apply-pgs-fields";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "apply-pgs", (body, hidden) => {
    const checked = validateApplyPgs(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, planningToStudy, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, planning_to_study: planningToStudy, lead_source: "APPLY PGS", source_page: sourcePage },
      choices: [{ list: "planning-to-study", picked: [planningToStudy], field: "planningToStudy", message: CHOOSE_STUDY_PLAN }]
    };
  });
}
