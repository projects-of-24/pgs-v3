import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateMedicalFinance } from "./medical-finance-fields";

/**
 * Medical pathway finance, opened from "Request it here" on /purpleusmle, /purpleplab and /purpleamc.
 * Figma popup-pgs-for-development: 0:1823 desktop, 0:1827 phone, 0:1825 and 0:1863 after sending.
 */
export const MEDICAL_FINANCE_CONTENT: PopupContent = {
  key: "medical-finance",
  endpoint: "/api/medical-finance",
  brand: {
    title: "#PGS",
    tag: { wide: "medical pathway finance", phone: "pathway finance" },
    tagline: { wide: ["Prepping your medical journey? Figure out your expenses"] },
    note: { wide: ["get the", "boost your", "PREP", "deserves"], phone: ["get the boost your", "PREP deserves"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  choices: [{ name: "prepStage", question: OPTION_LISTS["medical-prep"].question, list: "medical-prep" }],
  cta: "get my expense checklist",
  done: {
    title: ["you’re in"],
    // Figma's words. Nothing emails the checklist to the visitor yet: see docs/PREMIUM-MEDICAL-MODULAR.md.
    line: { wide: ["Your medical pathway expense", "checklist is on its way."] },
    art: "/assets/img/popups/peace.webp",
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validateMedicalFinance(values);
    return result.ok ? {} : result.errors;
  }
};
