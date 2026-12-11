import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateRotationEnquiry } from "./rotation-enquiry-fields";

/**
 * Rotation enquiry, opened from both "Secure Your Spot Now" buttons on /usmlerotation.
 * Figma popup-pgs-for-development: 0:2064 desktop, 0:2068 phone, 0:2066 and 0:2119 after sending.
 */
export const ROTATION_ENQUIRY_CONTENT: PopupContent = {
  key: "rotation-enquiry",
  endpoint: "/api/rotation-enquiry",
  brand: {
    title: "#PGS",
    tag: "for usmle rotation",
    tagline: { wide: ["Stuck between USMLE steps, rotations, and match strategy?"] },
    note: { wide: ["get the", "boost your", "PREP", "deserves"], phone: ["get the boost your", "PREP deserves"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  switches: { name: "aiming", question: OPTION_LISTS["rotation-aims"].question, list: "rotation-aims" },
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
    const result = validateRotationEnquiry(values);
    return result.ok ? {} : result.errors;
  }
};
