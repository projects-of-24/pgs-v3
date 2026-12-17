/**
 * The Quick Call popup's words, edited by a Super Admin at /ops/popups/quick-call (approved design, 15 Dec 2026).
 * Saved as the 'quick-call' row of the three audience tables (migration 20261229100000_quick_call.sql), next to
 * the other popups' rows, with the parts only this popup has. The Zoho calendar itself is Zoho's page.
 *
 * Who sees which screen:
 *   Anonymous: left side + details form → ready to book → calendar → booked
 *   Standard:  ready to book → calendar → booked (name, email and phone come from the profile)
 *   Premium:   left side + "You're already in Premium" (no booking)
 * Client-safe: used by the popup, the preview, the admin editor and the server.
 */
import { checkWords, type Audience, type PopupWords, type TextGroup, type TextPart } from "./popup-text";

export const QUICK_CALL = "quick-call";
/** "Book Your Free Scholarship Call" (/scholarship): the same popup and Zoho consultation (approved preview, 16 Dec 2026). */
export const SCHOLARSHIP_CALL = "scholarship-call";
/** "Start Your #purplePremium Journey" (/purplenonmedical): the same popup and Zoho consultation (owner, 17 Dec 2026). */
export const PREMIUM_JOURNEY_CALL = "premium-journey-call";
/** "Schedule Now" in the Meet + Greet card (USMLE, PLAB, AMC, non-medical Premium pages): the same popup and Zoho consultation (owner, 17 Dec 2026). */
export const SCHEDULE_NOW_CALL = "schedule-now-call";
/** "Book Your Appointment today" in the #helpHub card on the student Feed: the same popup and Zoho consultation (owner, 17 Dec 2026). */
export const FEED_BOOK_APPOINTMENT = "feed-book-appointment";
/** The call popups. Each has its own words row and lead source; all book the same Zoho consultation. */
export const CALL_POPUPS = [QUICK_CALL, SCHOLARSHIP_CALL, PREMIUM_JOURNEY_CALL, SCHEDULE_NOW_CALL, FEED_BOOK_APPOINTMENT] as const;
export type QuickCallKey = (typeof CALL_POPUPS)[number];

/** Any call popup (Quick Call, Scholarship Call, Premium Journey Call, Schedule Now Call or Feed Book Appointment). */
export function isQuickCall(value: unknown): value is QuickCallKey {
  return (CALL_POPUPS as readonly unknown[]).includes(value);
}

export const CALL_POPUP_NAMES: Record<QuickCallKey, string> = {
  "quick-call": "Quick call",
  "scholarship-call": "Scholarship call",
  "premium-journey-call": "Premium journey call",
  "schedule-now-call": "Schedule now call",
  "feed-book-appointment": "Feed book appointment"
};

/** call_leads.lead_source, call_bookings.call_from and the Zoho CRM Lead_Source. */
export const CALL_LEAD_SOURCES = {
  "quick-call": "QUICK CALL",
  "scholarship-call": "SCHOLARSHIP CALL",
  "premium-journey-call": "PREMIUM JOURNEY QUICK CALL",
  "schedule-now-call": "SCHEDULE NOW CALL",
  "feed-book-appointment": "FEED BOOK APPOINTMENT"
} as const satisfies Record<QuickCallKey, string>;
export type CallLeadSource = (typeof CALL_LEAD_SOURCES)[QuickCallKey];

export function callPopupOf(source: unknown): QuickCallKey {
  return CALL_POPUPS.find((popup) => CALL_LEAD_SOURCES[popup] === source) ?? QUICK_CALL;
}

/** The screens, in the order a visitor meets them; each is one tab in the editor and one screen in the preview. */
export const QUICK_CALL_GROUPS: Array<{ group: TextGroup; label: string; audiences: readonly Audience[] }> = [
  { group: "left", label: "Left side (purple)", audiences: ["anonymous", "premium"] },
  { group: "form", label: "Details form", audiences: ["anonymous"] },
  { group: "ready", label: "Ready to book", audiences: ["anonymous", "standard"] },
  { group: "premium", label: "Already in Premium", audiences: ["premium"] },
  { group: "calendar", label: "Calendar", audiences: ["anonymous", "standard"] },
  { group: "done", label: "Booked", audiences: ["anonymous", "standard"] }
];

function line(name: string, label: string, group: TextGroup, max: number, extra: Partial<TextPart> & { help?: string } = {}): TextPart {
  const { help, ...rest } = extra;
  return { name, label, group, fields: [{ name, label, kind: "line", max, ...(help ? { help } : {}) }], ...rest };
}

/** Limits follow the columns of the migration. */
const PARTS: readonly TextPart[] = [
  line("title", "Title", "left", 4),
  line("tag", "Name under the title", "left", 26),
  {
    name: "tagline", label: "Sentence", group: "left",
    fields: [{ name: "tagline", label: "Sentence", kind: "lines", max: 80, maxLines: 3, total: 130, help: "One line on desktop per row. Phones show it as one paragraph." }]
  },
  { name: "note", label: "Arrow and its words", group: "left", fields: [{ name: "note", label: "Arrow and its words", kind: "lines", max: 12, maxLines: 4, help: "One line per row." }] },
  line("cta", "Send button", "form", 24, { fixed: true }),
  line("form_line", "Small line under the button", "form", 60),
  line("ready_chip", "Chip", "ready", 24),
  line("ready_title", "Title", "ready", 30, { fixed: true }),
  line("ready_text", "Sentence", "ready", 140),
  line("ready_cta", "Book button", "ready", 24, { fixed: true }),
  line("ready_later", "Line under the button", "ready", 70),
  line("premium_chip", "Chip", "premium", 24),
  line("premium_title", "Title", "premium", 30, { fixed: true }),
  line("premium_text", "Sentence", "premium", 140),
  line("premium_cta", "Button", "premium", 24, { fixed: true, help: "Closes the popup." }),
  line("slots_line", "Line under the calendar", "calendar", 60, { help: "Plain words, no link. The calendar itself is changed in Zoho Bookings." }),
  line("booked_chip", "Chip", "done", 24),
  line("booked_title", "Title", "done", 30, { fixed: true, help: "The date and time of the call come from the booking and show under the title." }),
  line("booked_text", "Sentence", "done", 140),
  line("booked_small", "Small line", "done", 80)
];

/** The parts one audience sees. */
export function quickCallParts(audience: Audience): TextPart[] {
  const groups = new Set(QUICK_CALL_GROUPS.filter((entry) => entry.audiences.includes(audience)).map((entry) => entry.group));
  return PARTS.filter((part) => groups.has(part.group));
}

export function quickCallGroups(audience: Audience) {
  return QUICK_CALL_GROUPS.filter((entry) => entry.audiences.includes(audience));
}

/** The first words (the same as the migration's rows), and what the popup shows if the table cannot be read. */
const SHARED: Record<string, string> = {
  title: "#PGS",
  tag: "quick call",
  tagline: "Got questions? Clear them in one 15-minute call with the PGS team.",
  note: "pick a\ntime that\nsuits you",
  cta: "send & pick a time",
  form_line: "Your details go to the PGS team",
  ready_chip: "Logged in",
  ready_title: "You’re ready to book",
  ready_text: "You’ll talk with the PGS team on a 15-minute call.",
  ready_cta: "book a call",
  ready_later: "Details from your profile. Change them in Settings.",
  premium_chip: "Premium",
  premium_title: "You’re already in Premium",
  premium_text: "For any doubts, please contact your admin.",
  premium_cta: "ok, got it",
  slots_line: "Slots not available? Contact admin",
  booked_chip: "✓ Call booked",
  booked_title: "You’re booked!",
  booked_text: "Your join link is in your email.",
  booked_small: "Need to change it? Use the link in your email."
};

const BY_AUDIENCE: Record<Audience, Record<string, string>> = {
  anonymous: {
    ready_chip: "✓ Details saved",
    ready_text: "Pick a time that suits you. You’ll talk with the PGS team on a 15-minute call.",
    ready_later: "Or choose a time later: close this and press the button again.",
    booked_text: "We’ve emailed you the join link. The PGS team has your details too."
  },
  standard: {},
  premium: { tag: "#purplepremium", tagline: "You already have Premium support.", note: "we’ve got\nyour\nback" }
};

/** Scholarship Call's own left side (the same as its migration rows); Premium keeps the Premium left side. */
const SCHOLARSHIP: Record<string, string> = {
  tag: "scholarship call",
  tagline: "Clear your scholarship doubts in one call with the PGS team.",
  note: "find your\nscholarship\npath"
};
const PREMIUM_JOURNEY: Record<string, string> = {
  tag: "premium journey call",
  tagline: "Start your #purplePremium journey with one call to the PGS team.",
  note: "start your\npremium\njourney"
};
/** Schedule Now Call's own left side (the Meet + Greet card's words; the same as its migration rows). */
const SCHEDULE_NOW: Record<string, string> = {
  tag: "meet + greet",
  tagline: "Book a 15-minute call with a PGS expert. Pick a slot that suits you.",
  note: "meet an\nexpert"
};
/** Feed Book Appointment's own left side (the #helpHub card's words; the same as its migration rows). */
const FEED_APPOINTMENT: Record<string, string> = {
  tag: "#pgs #helpHub",
  tagline: "The #pgs #helpHub is here to give you straight answers. Book a 15-minute call.",
  note: "book your\nappointment"
};

export function quickCallDefaults(audience: Audience, popup: QuickCallKey = QUICK_CALL): PopupWords {
  const parts = quickCallParts(audience);
  const own = audience === "premium" ? {} : popup === SCHOLARSHIP_CALL ? SCHOLARSHIP : popup === PREMIUM_JOURNEY_CALL ? PREMIUM_JOURNEY : popup === SCHEDULE_NOW_CALL ? SCHEDULE_NOW : popup === FEED_BOOK_APPOINTMENT ? FEED_APPOINTMENT : {};
  const all = { ...SHARED, ...own, ...BY_AUDIENCE[audience] };
  return {
    text: Object.fromEntries(parts.flatMap((part) => part.fields).map(({ name }) => [name, all[name] ?? ""])),
    shown: Object.fromEntries(parts.filter((part) => !part.fixed).map((part) => [part.name, true]))
  };
}

export function checkQuickCallText(audience: Audience, input: { text?: unknown; shown?: unknown }) {
  return checkWords(quickCallParts(audience), input);
}

/**
 * The words the popup shows: hidden parts are empty, a shown part with a problem uses the first words.
 * Anything not sent keeps the first words.
 */
export function quickCallWords(audience: Audience, saved: unknown, popup: QuickCallKey = QUICK_CALL): Record<string, string> {
  const defaults = quickCallDefaults(audience, popup);
  const input = saved && typeof saved === "object" ? (saved as Partial<PopupWords>) : {};
  const { text, shown, errors } = checkQuickCallText(audience, {
    text: { ...defaults.text, ...(input.text && typeof input.text === "object" ? input.text : {}) },
    shown: { ...defaults.shown, ...(input.shown && typeof input.shown === "object" ? input.shown : {}) }
  });
  const words: Record<string, string> = {};
  for (const part of quickCallParts(audience)) {
    const show = part.fixed || shown[part.name];
    const broken = part.fields.some(({ name }) => errors[name]);
    for (const { name } of part.fields) words[name] = !show ? "" : broken ? defaults.text[name] ?? "" : text[name] ?? "";
  }
  return words;
}

/** Columns of the audience table this audience reads and writes: words, then show_<part>. */
export function quickCallColumns(audience: Audience): string[] {
  const parts = quickCallParts(audience);
  return [...parts.flatMap((part) => part.fields.map(({ name }) => name)), ...parts.filter((part) => !part.fixed).map(({ name }) => `show_${name}`)];
}
