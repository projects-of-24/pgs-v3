/**
 * The popup words a Super Admin can change at /ops/popups/<popup> (Figma master 21:1285, the comments
 * marked "dynamic"). Name, Email and Phone stay fixed in code, and so do the design, the pictures and the form rules.
 *
 * One master list of parts (MASTER_PARTS) is used by every popup; each popup gets the parts it has
 * (only popups with switches get the switch question, and so on). Each part can be shown or hidden;
 * a shown part must have its words, a hidden one may be left empty. The send button is always shown.
 * Phones use the desktop words (owner, 2026-12-14); the sentence flows as one paragraph there.
 *
 * Three sets of words, one per audience (owner, 2026-12-14): visitors who are not logged in, logged-in
 * students (Standard) and Premium students. Each audience has one table with one row per popup
 * (popup_content_not_loggedin, popup_content_loggedin, popup_content_premium; migration
 * 20261228130000_popup_content.sql, written from this file by popup-text-migration.test.ts).
 * Logged-in students are not asked for Name, Email and Phone: the server takes them from their account
 * (only what the account is missing is asked).
 * Client-safe: used by the popup, the preview, the admin editor and the server.
 */
import type { PopupBlock, PopupContent, PopupLabel, PopupText } from "./popup-content";
import { CONTENT } from "./popup-contents";
import { POPUPS } from "./popup-list";
import type { PopupKey } from "./popup-open";
import type { OptionListKey } from "./popup-registry";

/** line: one line. lines: one line per row. paragraphs: a blank line starts a new paragraph. link: a page or web address. */
export type TextKind = "line" | "lines" | "paragraphs" | "link";
/** left, form and done are every popup's; ready, premium and calendar are Quick Call's (quick-call-text.ts). */
export type TextGroup = "left" | "form" | "done" | "ready" | "premium" | "calendar";

export type TextField = {
  /** The table column. */
  name: string;
  label: string;
  help?: string;
  kind: TextKind;
  /** Characters per line (line, lines, link) or in all (paragraphs). */
  max: number;
  maxLines?: number;
  /** Characters in all, for "lines". */
  total?: number;
  /** The dropdown or switch options edited right under this field. */
  options?: OptionListKey;
};

/** One thing in the popup that is shown or hidden as a whole. Its switch is the column show_<name>. */
export type TextPart = {
  name: string;
  label: string;
  group: TextGroup;
  /** Always shown (the send button). */
  fixed?: boolean;
  /** Hiding this part takes a whole dropdown or switch group out of the popup (its content name): the visitor is not asked. */
  choice?: string;
  fields: readonly TextField[];
};

export type PopupWords = { text: Record<string, string>; shown: Record<string, boolean> };

export type Audience = "anonymous" | "standard" | "premium";

/** Who sees which words: the table of each audience, and its name in Super Admin. */
export const AUDIENCES: Record<Audience, { table: string; label: string; help: string }> = {
  anonymous: { table: "popup_content_not_loggedin", label: "Anonymous", help: "Visitors who are not logged in. They type their name, email and phone." },
  standard: { table: "popup_content_loggedin", label: "Standard", help: "Logged-in students. Name, email and phone come from their account, so they are not asked." },
  premium: { table: "popup_content_premium", label: "Premium", help: "Logged-in Premium students. Name, email and phone come from their account, so they are not asked." }
};

export const AUDIENCE_KEYS = Object.keys(AUDIENCES) as Audience[];

export function isAudience(value: unknown): value is Audience {
  return typeof value === "string" && Object.hasOwn(AUDIENCES, value);
}

/** The contact rows of every popup. A logged-in student is asked only for what their account is missing. */
export const CONTACT_FIELDS = ["name", "email", "phone"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

type PopupTextSpec = {
  /** Shown in Super Admin. */
  title: string;
  parts: readonly TextPart[];
  /** Figma's desktop words: the first row of the table, and what the popup shows if the table cannot be read. */
  defaults: PopupWords;
};

export const TEXT_GROUPS: Record<"left" | "form" | "done", string> = {
  left: "Left side (purple)",
  form: "Form",
  done: "After sending"
};

const QUESTION_MAX = 45;

/**
 * The master component's editable parts. Limits follow the room in the design (checked at the limit
 * on desktop and phone). `has` leaves out parts a popup does not have.
 */
const MASTER_PARTS: ReadonlyArray<{ part: (content: PopupContent) => TextPart; has?: (content: PopupContent) => boolean }> = [
  { part: () => single("title", "Title", "left", { kind: "line", max: 4 }) },
  { part: () => single("tag", "Name under the title", "left", { kind: "line", max: 26 }) },
  {
    part: () => single("tagline", "Sentence", "left", {
      kind: "lines", max: 80, maxLines: 3, total: 130, help: "One line on desktop per row. Phones show it as one paragraph."
    })
  },
  {
    // 12 fit next to the arrow; a popup whose Figma line is longer has room for it (partnership: no wrapping there).
    part: (content) => single("note", "Arrow and its words", "left", {
      kind: "lines", max: Math.max(12, longest(content.brand.note.wide)), maxLines: 4, help: "One line per row."
    })
  },
  {
    has: (content) => Boolean(content.switches),
    part: (content) => ({
      ...single("switch_question", "Switches", "form", { kind: "line", max: QUESTION_MAX, options: content.switches!.list, label: "Question" }),
      choice: content.switches!.name
    })
  },
  ...[0, 1].map((index) => ({
    has: (content: PopupContent) => Boolean(content.choices[index]),
    part: (content: PopupContent) => ({
      ...single(`question_${index + 1}`, content.choices.length > 1 ? `Dropdown ${index + 1}` : "Dropdown", "form", {
        kind: "line", max: QUESTION_MAX, options: content.choices[index].list, label: "Question"
      }),
      choice: content.choices[index].name
    })
  })),
  { part: () => ({ ...single("cta", "Send button", "form", { kind: "line", max: 24 }), fixed: true }) },
  {
    // “you’re in” fills the column; join the team has a smaller title.
    part: (content) => single("done_title", "Big title", "done", {
      kind: "lines", max: Math.max(9, longest(content.done.title)), maxLines: 2, help: "One line per row."
    })
  },
  { part: () => single("done_line", "Line under the picture", "done", { kind: "lines", max: 30, maxLines: 2, help: "One line per row." }) },
  {
    // The large style (one big sentence) has room for about two short lines.
    part: (content) => single("done_next", "What happens next", "done", {
      kind: "paragraphs",
      max: content.done.nextLarge ? 90 : 300,
      maxLines: content.done.nextLarge ? 2 : 4,
      help: "Leave a blank line between paragraphs. Start lines with “- ” for a list. **Two stars** make words bold (a bold phone number can be tapped to call). {Curly brackets} make words small."
    })
  },
  {
    part: () => ({
      name: "call",
      label: "Purple box",
      group: "done",
      fields: [
        { name: "call_text", label: "Question", kind: "line", max: 50 },
        { name: "call_link", label: "Link words", kind: "line", max: 34 },
        {
          name: "call_url",
          label: "Link goes to",
          help: "/quick-call opens the Quick Call popup. Or a page of this site such as /contact, or a full https:// address.",
          kind: "link",
          max: 300
        }
      ]
    })
  }
];

function longest(lines: readonly string[]): number {
  return Math.max(0, ...lines.map((line) => line.length));
}

function single(name: string, label: string, group: TextGroup, field: Omit<TextField, "name" | "label"> & { label?: string }): TextPart {
  return { name, label, group, fields: [{ label, ...field, name }] };
}

function partsFor(content: PopupContent): TextPart[] {
  return MASTER_PARTS.filter(({ has }) => !has || has(content)).map(({ part }) => part(content));
}

/** Figma's desktop words of a popup, from its content file. Parts it has no words for start hidden. */
function wordsFromContent(content: PopupContent, parts: readonly TextPart[]): PopupWords {
  const { brand, done } = content;
  const text: Record<string, string> = {
    title: brand.title,
    tag: wideOf(brand.tag),
    tagline: brand.tagline.wide.join("\n"),
    note: brand.note.wide.join("\n"),
    cta: wideOf(content.cta),
    done_title: done.title.join("\n"),
    done_line: done.line.wide.join("\n"),
    done_next: done.next ? textOfBlocks(done.next) : "",
    call_text: done.call?.text ?? "",
    call_link: done.call?.link ?? "",
    call_url: done.call?.href ?? ""
  };
  if (content.switches) text.switch_question = content.switches.question;
  content.choices.slice(0, 2).forEach((choice, index) => { text[`question_${index + 1}`] = wideOf(choice.question); });
  const shown = Object.fromEntries(parts.filter((part) => !part.fixed).map((part) => [part.name, part.fields.some(({ name }) => text[name])]));
  return { text, shown };
}

export const POPUP_TEXT: Record<PopupKey, PopupTextSpec> = Object.fromEntries(
  (Object.keys(CONTENT) as PopupKey[]).map((key) => {
    const parts = partsFor(CONTENT[key]);
    return [key, { title: POPUPS[key].name, parts, defaults: wordsFromContent(CONTENT[key], parts) }];
  })
) as unknown as Record<PopupKey, PopupTextSpec>;

/** Every word column of the audience tables, with the most characters any popup needs, in the master order. */
export function wordColumns(): Array<{ name: string; size: number; fixed: boolean; kind: TextKind }> {
  const columns = new Map<string, { name: string; size: number; fixed: boolean; kind: TextKind }>();
  for (const spec of Object.values(POPUP_TEXT)) {
    for (const part of spec.parts) {
      for (const field of part.fields) {
        const size = columnSize(field);
        const known = columns.get(field.name);
        columns.set(field.name, { name: field.name, size: Math.max(size, known?.size ?? 0), fixed: Boolean(part.fixed), kind: field.kind });
      }
    }
  }
  return [...columns.values()].sort((a, b) => masterOrder(a.name) - masterOrder(b.name));
}

/** The master component's order of parts and columns (a popup has some of them). */
const MASTER_ORDER = ["title", "tag", "tagline", "note", "switch_question", "question_1", "question_2", "cta", "done_title", "done_line", "done_next", "call", "call_text", "call_link", "call_url"];

function masterOrder(name: string): number {
  const index = MASTER_ORDER.indexOf(name);
  return index < 0 ? MASTER_ORDER.length : index;
}

/** Every part that can be hidden, by name, with its word columns (a show_<part> column each). */
export function hideableParts(): Array<{ name: string; fields: string[] }> {
  const parts = new Map<string, string[]>();
  for (const spec of Object.values(POPUP_TEXT)) {
    for (const part of spec.parts) if (!part.fixed) parts.set(part.name, part.fields.map(({ name }) => name));
  }
  return [...parts].map(([name, fields]) => ({ name, fields })).sort((a, b) => masterOrder(a.name) - masterOrder(b.name));
}

/** Builds the popup from its words. Words of hidden parts arrive empty. */
function apply(content: PopupContent, text: Record<string, string>, hidden: readonly string[]): PopupContent {
  return {
    ...content,
    brand: { ...content.brand, title: text.title, tag: text.tag, tagline: flowsOnPhone(text.tagline), note: textOf(text.note) },
    switches: content.switches && !hidden.includes(content.switches.name) ? { ...content.switches, question: text.switch_question } : undefined,
    choices: content.choices
      .map((choice, index) => ({ ...choice, question: text[`question_${index + 1}`] ?? choice.question }))
      .filter((choice) => !hidden.includes(choice.name)),
    cta: text.cta,
    done: {
      ...content.done,
      title: linesOf(text.done_title),
      line: textOf(text.done_line),
      next: blocksOf(text.done_next),
      call: text.call_text || text.call_link ? { text: text.call_text, link: text.call_link, href: text.call_url } : undefined
    },
    // What is not asked is never a problem.
    validate: hidden.length
      ? (values) => Object.fromEntries(Object.entries(content.validate(values)).filter(([name]) => !hidden.includes(name)))
      : content.validate
  };
}

export function hasPopupText(key: string): key is PopupKey {
  return Object.hasOwn(POPUP_TEXT, key);
}

export function fieldsOf(key: PopupKey): TextField[] {
  return POPUP_TEXT[key].parts.flatMap((part) => part.fields);
}

/** The option lists edited inside a popup's words card. */
export function optionListsIn(key: PopupKey): OptionListKey[] {
  return fieldsOf(key).flatMap((field) => (field.options ? [field.options] : []));
}

/**
 * The saved words over Figma's: a broken saved part keeps Figma's, a hidden part is left out.
 * `saved.ask` (from the words API): the contact rows a logged-in student must still fill; the others are left out.
 */
export function withPopupText(content: PopupContent, saved: unknown): PopupContent {
  const spec = POPUP_TEXT[content.key];
  const input = saved && typeof saved === "object" ? (saved as Partial<PopupWords> & { ask?: unknown }) : {};
  const built = buildFromWords(content, spec, input);
  return Array.isArray(input.ask) ? withoutContact(built, input.ask.filter((field): field is string => typeof field === "string")) : built;
}

/** Leaves out the name, email and phone rows that are not asked (the server fills them from the account). */
export function withoutContact(content: PopupContent, ask: readonly string[]): PopupContent {
  const skip = CONTACT_FIELDS.filter((field) => !ask.includes(field));
  if (!skip.length) return content;
  const validate = content.validate;
  return {
    ...content,
    fields: content.fields.filter((field) => !(skip as readonly string[]).includes(field.name)),
    validate: (values) => Object.fromEntries(Object.entries(validate(values)).filter(([name]) => !(skip as readonly string[]).includes(name)))
  };
}

function buildFromWords(content: PopupContent, spec: PopupTextSpec, input: Partial<PopupWords>): PopupContent {
  const { text, shown, errors } = checkPopupText(content.key, {
    text: { ...spec.defaults.text, ...(input.text && typeof input.text === "object" ? input.text : {}) },
    shown: { ...spec.defaults.shown, ...(input.shown && typeof input.shown === "object" ? input.shown : {}) }
  });
  const words: Record<string, string> = {};
  for (const part of spec.parts) {
    const show = part.fixed || shown[part.name];
    // A shown part with a problem in it uses Figma's words for the whole part.
    const broken = part.fields.some(({ name }) => errors[name]);
    for (const { name } of part.fields) words[name] = !show ? "" : broken ? spec.defaults.text[name] ?? "" : text[name] ?? "";
  }
  return apply(content, words, hiddenChoices(content.key, shown));
}

/** The dropdowns and switch groups (content names) a Super Admin hid: the popup does not ask them and the server does not need them. */
export function hiddenChoices(key: PopupKey, shown: Record<string, boolean>): string[] {
  return POPUP_TEXT[key].parts.flatMap((part) => (part.choice && shown[part.name] === false ? [part.choice] : []));
}

/** Tidies what was typed and lists what is wrong, by field name. Used by the editor, the server and the popup. */
export function checkPopupText(key: PopupKey, input: { text?: unknown; shown?: unknown }): PopupWords & { errors: Record<string, string> } {
  return checkWords(POPUP_TEXT[key]?.parts ?? [], input);
}

/** The same checks for any list of parts (Quick Call has its own, quick-call-text.ts). */
export function checkWords(parts: readonly TextPart[], input: { text?: unknown; shown?: unknown }): PopupWords & { errors: Record<string, string> } {
  const rawText = input.text && typeof input.text === "object" ? (input.text as Record<string, unknown>) : {};
  const rawShown = input.shown && typeof input.shown === "object" ? (input.shown as Record<string, unknown>) : {};
  const text: Record<string, string> = {};
  const shown: Record<string, boolean> = {};
  const errors: Record<string, string> = {};
  for (const part of parts) {
    const show = part.fixed ? true : rawShown[part.name] !== false;
    if (!part.fixed) shown[part.name] = show;
    for (const field of part.fields) {
      const value = tidy(field, rawText[field.name]);
      text[field.name] = value;
      const problem = problemWith(field, value, show);
      if (problem) errors[field.name] = problem;
    }
  }
  return { text, shown, errors };
}

function tidy(field: TextField, raw: unknown): string {
  if (typeof raw !== "string") return "";
  // No control characters except new lines; no spaces at the ends of lines.
  const text = raw.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "");
  const rows = text.split("\n").map((row) => row.trim());
  if (field.kind === "line" || field.kind === "link") return rows.join(" ").trim();
  if (field.kind === "lines") return rows.filter(Boolean).join("\n");
  return rows.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** A shown part needs its words. Hidden words may be empty, but what is kept must still fit. */
function problemWith(field: TextField, value: string, shown: boolean): string {
  if (!value) return shown ? "Type the words, or hide this part." : "";
  if (field.kind === "paragraphs") {
    if (value.length > field.max) return `Keep it to ${field.max} characters.`;
    if (field.maxLines && value.split(/\n\n/).length > field.maxLines) return `Keep it to ${field.maxLines} paragraphs.`;
    return "";
  }
  const rows = value.split("\n");
  if (field.maxLines && rows.length > field.maxLines) return `Keep it to ${field.maxLines} lines.`;
  if (rows.some((row) => row.length > field.max)) return field.kind === "lines" ? `Keep each line to ${field.max} characters.` : `Keep it to ${field.max} characters.`;
  if (field.total && value.replace(/\n/g, "").length > field.total) return `Keep it to ${field.total} characters in all.`;
  if (field.kind === "link" && !safeLink(value)) return "Use a page of this site such as /contact, or a full https:// address.";
  return "";
}

/** The most characters a column can hold. */
export function columnSize(field: TextField): number {
  if (field.kind === "lines" && field.maxLines) return Math.min(field.total ?? Infinity, field.max * field.maxLines) + field.maxLines - 1;
  return field.max;
}

/** A page of this site (/contact) or an https address. Nothing that runs code or leaves for another scheme. */
export function safeLink(value: string): boolean {
  if (/^\/(?![/\\])[^\s]*$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function wideOf(label: PopupLabel): string {
  return typeof label === "string" ? label : label.wide;
}

function linesOf(value: string | undefined): string[] {
  return (value ?? "").split("\n").map((row) => row.trim()).filter(Boolean);
}

function textOf(value: string): PopupText {
  return { wide: linesOf(value) };
}

/** The desktop rows, and on phones the same words as one paragraph (Figma). */
function flowsOnPhone(value: string): PopupText {
  const wide = linesOf(value);
  return wide.length > 1 ? { wide, phone: [wide.join(" ")] } : { wide };
}

/** A bold phone number can be tapped to call: 10 digits are an Indian number. */
function telOf(words: string): string | undefined {
  if (!/^\+?[\d\s()-]{8,20}$/.test(words)) return undefined;
  const digits = words.replace(/[^\d+]/g, "");
  return `tel:${digits.startsWith("+") ? digits : digits.length === 10 ? `+91${digits}` : digits}`;
}

/** Paragraphs and lists, with **bold** and {small} words. */
export function blocksOf(value: string): PopupBlock[] {
  return value
    .split(/\n\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph): PopupBlock => {
      const rows = paragraph.split("\n").map((row) => row.trim()).filter(Boolean);
      if (rows.every((row) => /^- /.test(row))) return { list: rows.map((row) => row.slice(2).trim()) };
      return {
        text: rows
          .join(" ")
          .split(/(\{[^{}]*\}|\*\*[^*]+\*\*)/)
          .filter(Boolean)
          .map((piece) => {
            if (piece.startsWith("{") && piece.endsWith("}")) return { small: piece.slice(1, -1) };
            if (piece.startsWith("**") && piece.endsWith("**")) {
              const bold = piece.slice(2, -2);
              const href = telOf(bold);
              return href ? { bold, href } : { bold };
            }
            return piece;
          })
      };
    });
}

/** The words of blocks, written the way the editor reads them. */
function textOfBlocks(blocks: readonly PopupBlock[]): string {
  return blocks
    .map((block) => {
      if ("list" in block) return block.list.map((item) => `- ${item}`).join("\n");
      return block.text.map((piece) => (typeof piece === "string" ? piece : "small" in piece ? `{${piece.small}}` : `**${piece.bold}**`)).join("");
    })
    .join("\n\n");
}

/** Nothing to show: an empty label or text (a hidden part). */
export function isBlank(value: PopupLabel | PopupText | readonly string[] | undefined): boolean {
  if (!value) return true;
  if (typeof value === "string") return !value;
  if (Array.isArray(value)) return value.length === 0;
  if ("wide" in value && typeof value.wide === "string") return !value.wide && !(value as { phone: string }).phone;
  const text = value as PopupText;
  return text.wide.length === 0 && !text.phone?.length;
}
