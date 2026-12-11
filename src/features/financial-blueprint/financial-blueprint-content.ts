import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateFinancialBlueprint } from "./financial-blueprint-fields";

/**
 * Financial blueprint, opened from "Request it here" on /explorecountries.
 * Figma popup-pgs-for-development: 0:1885 desktop, 0:1889 phone, 0:1887 and 0:1925 after sending.
 */
export const FINANCIAL_BLUEPRINT_CONTENT: PopupContent = {
  key: "financial-blueprint",
  endpoint: "/api/financial-blueprint",
  brand: {
    title: "#PGS",
    tag: "financial blueprint",
    tagline: { wide: ["Planning to study abroad? Know your real costs first."] },
    note: { wide: ["get the", "boost your", "PREP", "deserves"], phone: ["get the boost your", "PREP deserves"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  choices: [{ name: "studyStage", question: OPTION_LISTS["financial-blueprint"].question, list: "financial-blueprint" }],
  cta: "get my expense checklist",
  done: {
    title: ["you’re in"],
    // Figma's words. Nothing emails the checklist to the visitor yet: see docs/EXPLORE-COUNTRIES-MODULAR.md.
    line: { wide: ["Your study abroad expense", "checklist is on its way."], phone: ["Your study abroad", "expense checklist", "is on its way."] },
    art: "/assets/img/popups/peace.webp",
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validateFinancialBlueprint(values);
    return result.ok ? {} : result.errors;
  }
};
