import { EMAIL_FIELD, NAME_FIELD, PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateJoinTeam } from "./join-team-fields";

/**
 * Join the Team (#PGS Referral Access).
 * Figma popup-pgs-for-development: 0:1141 desktop, 0:1081 phone, 0:1128 and 0:1117 after sending.
 */
export const JOIN_TEAM_CONTENT: PopupContent = {
  key: "join-team",
  endpoint: "/api/join-team",
  brand: {
    title: "#PGS",
    tag: "Referral access",
    tagline: { wide: ["Lets do some projects"] },
    note: { wide: ["lets", "scale"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, PHONE_FIELD],
  choices: [{ name: "referralInterest", question: OPTION_LISTS["join-team"].question, list: "join-team" }],
  cta: "lets connect",
  done: {
    title: ["Hi future", "team member"],
    line: { wide: ["we will connect with you soon"], phone: ["we will connect", "with you soon"] },
    art: "/assets/img/popups/peace.webp"
  },
  validate: (values) => {
    const result = validateJoinTeam(values);
    return result.ok ? {} : result.errors;
  }
};
