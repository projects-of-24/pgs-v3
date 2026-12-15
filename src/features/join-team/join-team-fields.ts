/**
 * Join the Team popup — shared field rules (browser + server).
 * The referral options are data (join_team_drop_down table, edited at /ops/popups). They should
 * also exist in the Zoho Referral_Interest picklist.
 */

export type JoinTeamInput = {
  name: string;
  email: string;
  phone: string;
  referralInterest: string | null;
  sourcePage: string;
};

export type JoinTeamFieldErrors = Partial<Record<"name" | "email" | "phone" | "referralInterest", string>>;

export type JoinTeamValidation =
  | { ok: true; value: JoinTeamInput }
  | { ok: false; errors: JoinTeamFieldErrors };

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

const EMAIL_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9_%+-])?@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/;

export const NAME_MIN_LETTERS = 3;
export const NAME_MAX_LENGTH = 50;

/** Owner rule (2026-12-02): letters and spaces only, at least 3 letters, up to 50 characters. */
export function nameError(name: string): string {
  if (!name) return "Enter your name.";
  if (!/^[\p{L}\s]+$/u.test(name)) return "Use letters and spaces only.";
  if ((name.match(/\p{L}/gu) ?? []).length < NAME_MIN_LETTERS) return `Name must have at least ${NAME_MIN_LETTERS} letters.`;
  if (name.length > NAME_MAX_LENGTH) return `Name can be up to ${NAME_MAX_LENGTH} characters.`;
  return "";
}

/**
 * Top-level domains accepted after the last dot. Every 2-letter ending is a
 * country code (.in, .uk, .us …); longer ones must be a real generic TLD.
 * The server also checks the domain can receive mail (DNS MX lookup).
 */
const GENERIC_TLDS = new Set([
  "com", "net", "org", "edu", "gov", "mil", "int", "info", "biz", "name", "pro", "mobi", "asia", "jobs", "tel", "travel",
  "app", "dev", "io", "ai", "co", "me", "tech", "online", "site", "store", "shop", "xyz", "cloud", "digital", "email",
  "studio", "study", "academy", "education", "school", "college", "university", "institute", "live", "life", "world",
  "today", "global", "agency", "solutions", "services", "company", "group", "team", "work", "works", "network", "systems",
  "software", "consulting", "media", "news", "blog", "design", "art", "page", "space", "website", "web", "link", "one",
  "plus", "club", "family", "health", "care", "clinic", "doctor", "law", "finance", "money", "bank", "capital", "ventures",
  "foundation", "ngo", "org", "social", "zone", "center", "city", "london", "berlin", "nyc", "eu", "africa", "lat"
]);

/** Empty string when valid, otherwise the message to show. */
export function emailError(email: string): string {
  if (!email) return "Enter your email address.";
  if (email.length > 254 || email.includes("..") || !EMAIL_PATTERN.test(email)) return "Enter a valid email address, like name@example.com.";
  const tld = email.slice(email.lastIndexOf(".") + 1).toLowerCase();
  if (!(tld.length === 2 || GENERIC_TLDS.has(tld))) return "Check the part after the last dot (for example .com or .in).";
  return "";
}

/**
 * Indian mobile by default (WhatsApp): 10 digits starting 6–9, optionally with
 * +91 / 91 / 0 in front. Other countries must start with + and a country code.
 */
export function phoneError(phone: string): string {
  if (!phone) return "Enter your phone number.";
  if (!/^\+?[\d\s()-]+$/.test(phone)) return "Use only numbers, spaces and a leading +.";
  const digits = phone.replace(/\D/g, "");
  const international = phone.trim().startsWith("+");
  const indian = !international || digits.startsWith("91");
  if (indian) {
    let national = digits;
    if (international || (digits.length === 12 && digits.startsWith("91"))) national = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith("0")) national = digits.slice(1);
    if (!/^[6-9]\d{9}$/.test(national)) return "Enter a valid 10-digit mobile number (starts with 6, 7, 8 or 9).";
    return "";
  }
  if (digits.length < 8 || digits.length > 15) return "Enter a valid number with country code, like +44 7700 900123.";
  return "";
}

export const CHOOSE_REFERRAL = "Choose a referral type.";

/** `hidden`: dropdowns not in the popup (popup-text.ts hiddenChoices), their answer is null; and name, email, phone from a logged-in account. */
export function validateJoinTeam(raw: Record<string, unknown>, hidden: readonly string[] = []): JoinTeamValidation {
  const name = text(raw.name, 120);  // trimmed; length rule checked in nameError
  const email = text(raw.email, 254).toLowerCase();
  const phone = text(raw.phone, 32);
  const asked = !hidden.includes("referralInterest");
  const interest = asked ? text(raw.referralInterest, 40) : "";
  const sourcePage = text(raw.sourcePage, 120).replace(/[^\w\-/.?=&#%]/g, "") || "unknown";

  // Name, email or phone in `hidden` come from a logged-in student's account: no form rule (the phone may be empty).
  const typed = (field: string) => !hidden.includes(field);
  const errors: JoinTeamFieldErrors = {};
  const nameProblem = typed("name") ? nameError(name) : "";
  if (nameProblem) errors.name = nameProblem;
  const emailProblem = typed("email") ? emailError(email) : "";
  if (emailProblem) errors.email = emailProblem;
  const phoneProblem = typed("phone") ? phoneError(phone) : "";
  if (phoneProblem) errors.phone = phoneProblem;
  if (asked && !interest) errors.referralInterest = CHOOSE_REFERRAL;

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, email, phone, referralInterest: interest || null, sourcePage } };
}
