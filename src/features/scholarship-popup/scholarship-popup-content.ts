import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateScholarship } from "./scholarship-popup-fields";

/**
 * Scholarships await, opened from "Let's Find Your Scholarships" on /scholarship.
 * Figma popup-pgs-for-development: 0:1688 desktop, 0:1751 phone, 0:1794 and 0:1735 after sending.
 */
export const SCHOLARSHIP_CONTENT: PopupContent = {
  key: "scholarship",
  endpoint: "/api/scholarship",
  brand: {
    title: "#PGS",
    tag: "scholarships Await",
    tagline: {
      wide: ["Different scholarships have different criteria,", "figure out which alls you can stand in."],
      phone: ["Different scholarships have different criteria, figure out which alls you can stand in."]
    },
    note: { wide: ["lets get your", "options", "ready"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  choices: [
    { name: "country", question: { wide: "Country aiming for", phone: "Country aiming for?" }, list: "country" },
    { name: "courseLevel", question: OPTION_LISTS["course-level"].question, list: "course-level" }
  ],
  cta: { wide: "share update", phone: "I Need the Kit" },
  done: {
    title: ["you’re in"],
    line: { wide: ["lets get things moving."] },
    art: "/assets/img/popups/peace.webp",
    // Figma's words. Nothing emails the guide to the visitor yet: see docs/SCHOLARSHIP-MODULAR.md.
    next: [
      { text: ["We’ve sent the #PGS Scholarship Guide to your email."] },
      { text: ["This covers the basics you actually need."] },
      {
        text: [
          "We’ll send your study toolkit and important updates on WhatsApp ",
          { small: "(If you shared your WhatsApp number)." },
          " No spam. Unsubscribe anytime."
        ]
      }
    ],
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validateScholarship(values);
    return result.ok ? {} : result.errors;
  }
};
