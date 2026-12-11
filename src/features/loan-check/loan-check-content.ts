import { CLARITY_CALL, EMAIL_FIELD, NAME_FIELD, OPTIONAL_PHONE_FIELD, type PopupContent } from "@/features/popups/popup-content";
import { OPTION_LISTS } from "@/features/popups/popup-registry";
import { validateLoanCheck } from "./loan-check-fields";

/**
 * Check loan eligibility (#PGS Loan Check 101), opened from "Check Your Eligibility" on /finance.
 * Figma popup-pgs-for-development: 0:1553 desktop, 0:1557 phone, 0:1555 and 0:1605 after sending.
 */
export const LOAN_CHECK_CONTENT: PopupContent = {
  key: "loan-check",
  endpoint: "/api/loan-check",
  brand: {
    title: "#PGS",
    tag: "loan check 101",
    tagline: { wide: ["Not sure if you’ll get a study abroad loan?", "Check your eligibility"] },
    note: { wide: ["get the", "boost your", "PREP", "deserves"], phone: ["get the boost your", "PREP deserves"] },
    art: "/assets/img/popups/bump.webp"
  },
  fields: [NAME_FIELD, EMAIL_FIELD, OPTIONAL_PHONE_FIELD],
  switches: { name: "aiming", question: OPTION_LISTS["loan-aiming"].question, list: "loan-aiming" },
  choices: [{ name: "country", question: OPTION_LISTS.country.question, list: "country" }],
  cta: "check my eligibility",
  done: {
    title: ["you’re in"],
    line: { wide: ["lets get things moving."], phone: ["We’re checking your", "loan eligibility."] },
    art: "/assets/img/popups/peace.webp",
    next: [
      { text: ["Here’s what happens next:"] },
      { list: ["We review your profile", "Estimate your approval chances", "Match you with suitable lenders"] },
      { text: ["A PGS advisor will contact you shortly"] }
    ],
    call: CLARITY_CALL
  },
  validate: (values) => {
    const result = validateLoanCheck(values);
    return result.ok ? {} : result.errors;
  }
};
