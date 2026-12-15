import { CHOOSE_REFERRAL, validateJoinTeam } from "@/features/join-team/join-team-fields";
import { submitPopupLead } from "@/lib/popup-leads-server";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  return submitPopupLead(request, "join-team", (body, hidden) => {
    const checked = validateJoinTeam(body, hidden);
    if (!checked.ok) return checked;
    const { name, email, phone, referralInterest, sourcePage } = checked.value;
    return {
      ok: true,
      email,
      row: { name, email, phone: phone || null, referral_interest: referralInterest, lead_source: "JOIN THE TEAM", source_page: sourcePage },
      choices: [{ list: "join-team", picked: [referralInterest], field: "referralInterest", message: CHOOSE_REFERRAL }]
    };
  });
}
