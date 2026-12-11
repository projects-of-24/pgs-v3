import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validatePartnership } from "./partnership-fields";

/**
 * Partnership enquiry, opened from "Partner With Us" on /unitieup. No dropdown, only the switches.
 * Figma popup-pgs-for-development: 0:1996 desktop, 0:2000 phone, 0:1998 and 0:2041 after sending.
 */
export const PARTNERSHIP_CONTENT: PopupContent = {
  key: "partnership",
  endpoint: "/api/partnership",
  brand: {
    title: "#PGS",
    tag: "partnerships",
    tagline: { wide: ["We work with institutions to create", "international exposure, structured programs, and real outcomes."] },
    note: { wide: ["Build global", "pathways for", "your students."], phone: ["Build global", "pathways for your", "students."] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  switches: { name: "aiming", question: OPTION_LISTS["partnership-aiming"].question, list: "partnership-aiming" },
  choices: [],
  cta: "Let’s build something",
  done: {
    title: ["you’re in"],
    line: { wide: ["lets get things moving."] },
    art: "/assets/img/popups/peace.webp",
    next: [{ text: ["Our partnerships team will review your details"] }, { text: ["and reach out to you shortly."] }],
    nextLarge: true,
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validatePartnership(values);
    return result.ok ? {} : result.errors;
  }
};
