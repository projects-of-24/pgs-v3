import { CHOOSE_COUNTRY } from "@/features/popups/popup-contact";
import { CHOOSE_COURSE_LEVEL, validateScholarship } from "@/features/scholarship-popup/scholarship-popup-fields";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "scholarship", (body, hidden) => {
    const checked = validateScholarship(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, country, courseLevel, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone, country, course_level: courseLevel, lead_source: "SCHOLARSHIP", source_page: sourcePage },
      choices: [
        { list: "country", picked: [country], field: "country", message: CHOOSE_COUNTRY },
        { list: "course-level", picked: [courseLevel], field: "courseLevel", message: CHOOSE_COURSE_LEVEL }
      ]
    };
  });
}
