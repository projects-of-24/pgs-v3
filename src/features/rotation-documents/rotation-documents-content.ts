import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateRotationDocuments } from "./rotation-documents-fields";

/**
 * Rotation documents checklist, opened from "Request it here" on /usmlerotation.
 * Nothing emails the checklist to the visitor yet: see docs/USMLE-ROTATION-MODULAR.md.
 * Figma popup-pgs-for-development: 0:2138 desktop, 0:2142 phone, 0:2140 and 0:2178 after sending.
 */
export const ROTATION_DOCUMENTS_CONTENT: PopupContent = {
  key: "rotation-documents",
  endpoint: "/api/rotation-documents",
  brand: {
    title: "#PGS",
    tag: "for usmle rotation",
    tagline: { wide: ["Get checklist you need", "to secure your US clinical rotations."] },
    note: { wide: ["get the", "boost your", "PREP", "deserves"], phone: ["get the boost your", "PREP deserves"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  choices: [{ name: "describesBest", question: OPTION_LISTS["rotation-best"].question, list: "rotation-best" }],
  cta: "i need to join",
  done: {
    title: ["you’re in"],
    line: { wide: ["lets get things moving."] },
    art: "/assets/img/popups/peace.webp",
    next: [{ text: ["A ", { bold: "USCE" }, " advisor will contact you shortly."] }],
    nextLarge: true,
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validateRotationDocuments(values);
    return result.ok ? {} : result.errors;
  }
};
