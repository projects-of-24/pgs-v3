import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateApplyPgs } from "./apply-pgs-fields";

/**
 * Apply with PGS (#PGS Lets connect), opened from the "apply with #PGS" strip on /scholarship.
 * Figma popup-pgs-for-development: 0:1628 desktop, 0:1632 phone, 0:1630 and 0:1668 after sending.
 */
export const APPLY_PGS_CONTENT: PopupContent = {
  key: "apply-pgs",
  endpoint: "/api/apply-pgs",
  brand: {
    title: "#PGS",
    tag: "Lets connect",
    tagline: {
      wide: ["Lost Between Courses, Deadlines, and Decisions? Kickstart your study journey", "with us."],
      phone: ["Lost Between Courses, Deadlines, and Decisions? Kickstart with our ebook."]
    },
    note: { wide: ["get the", "boost your", "PREP", "deserves"], phone: ["get the boost your", "PREP deserves"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  choices: [{ name: "planningToStudy", question: OPTION_LISTS["planning-to-study"].question, list: "planning-to-study" }],
  cta: "get call from #pgs",
  done: {
    title: ["you’re in"],
    line: { wide: ["lets get things moving."] },
    art: "/assets/img/popups/peace.webp",
    next: [
      {
        text: [
          "We got your details, will connect soon. If you are in a hurry give us a call on ",
          { bold: "9566566298", href: "tel:+919566566298" },
          " or book an appointment below."
        ]
      }
    ],
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validateApplyPgs(values);
    return result.ok ? {} : result.errors;
  }
};
