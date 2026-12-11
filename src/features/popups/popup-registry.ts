/**
 * Every list of popup options a Super Admin can edit at /ops/popups (one card per list).
 *
 * To add a list: a migration that creates its table (see 20261227120000_loan_leads_and_popup_lists.sql)
 * and an entry here. To add a popup, see popup-host.tsx.
 */
export const OPTION_LISTS = {
  "join-team": {
    title: "Join the Team",
    description: "Opens from “Join The Team!” in the footer.",
    question: "What kind of referral you are interested in?",
    table: "join_team_drop_down"
  },
  "loan-aiming": {
    title: "Loan check: aims",
    description: "The switches in the popup that opens from “Check Your Eligibility” on the Finance page.",
    question: "What are you aiming to sort out?",
    table: "aiming_dropdown"
  },
  country: {
    title: "Countries",
    description: "Used in two popups: the loan check, and “Let’s Find Your Scholarships” on the Scholarship page. The first country is already chosen.",
    question: "What country you are planning to study?",
    table: "country_list_dropdown"
  },
  "planning-to-study": {
    title: "Apply with PGS: study plans",
    description: "The dropdown in the popup that opens from “apply with #PGS” on the Scholarship page.",
    question: "What are you planning to study?",
    table: "planning_to_study_dropdown"
  },
  "course-level": {
    title: "Scholarship: course levels",
    description: "The second dropdown in the popup that opens from “Let’s Find Your Scholarships” on the Scholarship page.",
    question: "Course Level",
    table: "course_level_dropdown"
  },
  "medical-prep": {
    title: "Medical finance: what describes you",
    description: "The dropdown in the popup that opens from “Request it here” on the USMLE, PLAB and AMC pages.",
    question: "What describes you best?",
    table: "medical_prep_dropdown"
  },
  "financial-blueprint": {
    title: "Financial blueprint: what describes you",
    description: "The dropdown in the popup that opens from “Request it here” on the Explore Countries page.",
    question: "What describes you best?",
    table: "financial_drop_down"
  },
  "partnership-aiming": {
    title: "Partnership: aims",
    description: "The switches in the popup that opens from “Partner With Us” on the University Tie-up page.",
    question: "What are you aiming to sort out?",
    table: "partnership_aiming_dropdown"
  },
  "rotation-aims": {
    title: "Rotation enquiry: aims",
    description: "The switches in the popup that opens from “Secure Your Spot Now” on the USMLE Rotation page. Words in (brackets) are hidden on phones.",
    question: "What are you aiming to sort out?",
    table: "rotation_enquiry_aims_dropdown"
  },
  "rotation-best": {
    title: "Rotation: what describes you",
    description: "Used in two popups on the USMLE Rotation page: “Secure Your Spot Now” and “Request it here”.",
    question: "What describes you best?",
    table: "rotation_best_dropdown"
  }
} as const;

export type OptionListKey = keyof typeof OPTION_LISTS;
export type PopupOption = { id: string; label: string };

export const OPTION_LIST_KEYS = Object.keys(OPTION_LISTS) as OptionListKey[];
export const OPTION_MAX_LENGTH = 40;

export function isOptionListKey(value: unknown): value is OptionListKey {
  return typeof value === "string" && Object.hasOwn(OPTION_LISTS, value);
}

export function cleanOptionLabel(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function optionLabelError(label: string): string {
  if (!label) return "Type the option first.";
  if (label.length > OPTION_MAX_LENGTH) return `Keep the option to ${OPTION_MAX_LENGTH} characters.`;
  return "";
}
