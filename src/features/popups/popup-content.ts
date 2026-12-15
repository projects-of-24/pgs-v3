import type { HTMLInputAutoCompleteAttribute } from "react";
import { NAME_MAX_LENGTH } from "@/features/join-team/join-team-fields";
import type { PopupKey } from "./popup-open";
import type { OptionListKey } from "./popup-registry";

export type PopupValues = Record<string, string>;
export type PopupErrors = Record<string, string | undefined>;

export type PopupField = {
  name: string;
  label: string;
  /** Shown in the empty box. Each entry is one line on a phone; they sit on one line elsewhere. */
  hint?: readonly string[];
  /** No red star. */
  optional?: boolean;
  type: "text" | "email" | "tel";
  autoComplete: HTMLInputAutoCompleteAttribute;
  maxLength: number;
  /** Drops characters the field never accepts, while typing. */
  clean: (value: string) => string;
};

/** Text broken into lines, with its own line breaks for phones when Figma has them. */
export type PopupText = { wide: readonly string[]; phone?: readonly string[] };

/** A label with its own words on phones when Figma has them. */
export type PopupLabel = string | { wide: string; phone: string };

/** A dropdown: the visitor picks one option of an editable list. */
export type PopupChoice = { name: string; question: PopupLabel; list: OptionListKey };

/** One paragraph (plain, bold, linked or small pieces of text) or one list. */
export type PopupBlock =
  | { list: readonly string[] }
  | { text: ReadonlyArray<string | { bold: string; href?: string } | { small: string }> };

/** Everything that differs between popups. The design is the same for all (pgs-popup.tsx). */
export type PopupContent = {
  key: PopupKey;
  /** Where the form is sent (POST, JSON). */
  endpoint: string;
  brand: { title: string; tag: PopupLabel; tagline: PopupText; note: PopupText; art: string };
  fields: readonly PopupField[];
  /** Optional on/off switches, all on at first. Sent as a list of the labels left on. */
  switches?: { name: string; question: string; list: OptionListKey };
  /** The yellow dropdowns. */
  choices: readonly PopupChoice[];
  cta: PopupLabel;
  done: {
    title: readonly string[];
    line: PopupText;
    art: string;
    /** Optional extra columns: what happens next, and a purple box with a link. */
    next?: readonly PopupBlock[];
    /** The "next" column as one large sentence (small on phones). */
    nextLarge?: boolean;
    call?: { text: string; link: string; href: string };
  };
  /** Problems by field name. Empty when the form can be sent. */
  validate: (values: PopupValues) => PopupErrors;
};

/** The three rows every popup starts with. */
export const NAME_FIELD: PopupField = {
  name: "name",
  label: "Enter Name",
  type: "text",
  autoComplete: "name",
  maxLength: NAME_MAX_LENGTH,
  clean: (value) => value.replace(/[^\p{L}\s]/gu, "")
};
export const EMAIL_FIELD: PopupField = {
  name: "email",
  label: "Email",
  type: "email",
  autoComplete: "email",
  maxLength: 254,
  clean: (value) => value.trim()
};
export const PHONE_FIELD: PopupField = {
  name: "phone",
  label: "Phone",
  hint: ["(Whatsapp number preffered)"],
  type: "tel",
  autoComplete: "tel",
  maxLength: 32,
  clean: (value) => value.replace(/[^\d+\s()-]/g, "")
};
export const OPTIONAL_PHONE_FIELD: PopupField = {
  ...PHONE_FIELD,
  optional: true,
  hint: ["(Whatsapp number preffered)", "(optional)"]
};

/** The purple box after sending. /quick-call opens the Quick Call popup (pgs-popup.tsx); without scripts it goes to /contact. */
export const QUICK_CALL_HREF = "/quick-call";
export const CLARITY_CALL = { text: "Need to sort out the study journey?", link: "Book a free 15min clarity call", href: QUICK_CALL_HREF };
