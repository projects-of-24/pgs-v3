import { describe, expect, it } from "vitest";
import { validateJoinTeam } from "@/features/join-team/join-team-fields";
import { validateLoanCheck } from "@/features/loan-check/loan-check-fields";
import { validateScholarship } from "@/features/scholarship-popup/scholarship-popup-fields";
import type { PopupContent, PopupLabel, PopupText } from "./popup-content";
import { CONTENT } from "./popup-contents";
import type { PopupKey } from "./popup-open";
import { AUDIENCES, blocksOf, checkPopupText, hiddenChoices, hideableParts, isAudience, isBlank, POPUP_TEXT, safeLink, withoutContact, withPopupText, wordColumns } from "./popup-text";

const KEYS = Object.keys(CONTENT) as PopupKey[];
const scholarship = POPUP_TEXT.scholarship.defaults;
const withText = (key: PopupKey, text: Record<string, unknown>, shown: Record<string, boolean> = {}) =>
  withPopupText(CONTENT[key], { text: { ...POPUP_TEXT[key].defaults.text, ...text }, shown: { ...POPUP_TEXT[key].defaults.shown, ...shown } });

/** A content file as it shows with Figma's desktop words on phones too. */
function onDesktopWords(content: PopupContent) {
  const wide = (label: PopupLabel) => (typeof label === "string" ? label : label.wide);
  const flow = (text: PopupText): PopupText => (text.wide.length > 1 ? { wide: text.wide, phone: [text.wide.join(" ")] } : { wide: text.wide });
  return {
    brand: { ...content.brand, tag: wide(content.brand.tag), tagline: flow(content.brand.tagline), note: { wide: content.brand.note.wide } },
    switches: content.switches,
    choices: content.choices.map((choice) => ({ ...choice, question: wide(choice.question) })),
    cta: wide(content.cta),
    done: { ...content.done, line: { wide: content.done.line.wide }, next: content.done.next ?? [], call: content.done.call }
  };
}

describe("popup words: one master component for every popup", () => {
  it.each(KEYS)("%s: Figma's words give the same popup as its content file", (key) => {
    const { brand, switches, choices, cta, done } = withPopupText(CONTENT[key], POPUP_TEXT[key].defaults);
    expect({ brand, switches, choices, cta, done }).toEqual(onDesktopWords(CONTENT[key]));
  });

  it.each(KEYS)("%s: Figma's words fit the limits", (key) => {
    expect(checkPopupText(key, POPUP_TEXT[key].defaults).errors).toEqual({});
  });

  it("every popup has the master parts it uses, and only those", () => {
    const parts = (key: PopupKey) => POPUP_TEXT[key].parts.map((part) => part.name);
    const master = ["title", "tag", "tagline", "note", "cta", "done_title", "done_line", "done_next", "call"];
    for (const key of KEYS) expect(parts(key)).toEqual(expect.arrayContaining(master));
    expect(parts("scholarship")).toEqual(expect.arrayContaining(["question_1", "question_2"]));
    expect(parts("partnership")).toContain("switch_question");
    expect(parts("partnership")).not.toContain("question_1");
    expect(parts("join-team")).not.toContain("switch_question");
  });

  it("three audiences, each with its own table", () => {
    expect(Object.fromEntries(Object.entries(AUDIENCES).map(([key, { table }]) => [key, table]))).toEqual({
      anonymous: "popup_content_not_loggedin",
      standard: "popup_content_loggedin",
      premium: "popup_content_premium"
    });
    expect(isAudience("standard")).toBe(true);
    expect(isAudience("staff")).toBe(false);
  });

  it("the audience tables have every master column, sized for the popup that needs most", () => {
    const columns = Object.fromEntries(wordColumns().map((column) => [column.name, column.size]));
    expect(Object.keys(columns)).toEqual([
      "title", "tag", "tagline", "note", "switch_question", "question_1", "question_2", "cta",
      "done_title", "done_line", "done_next", "call_text", "call_link", "call_url"
    ]);
    expect(columns.note).toBeGreaterThanOrEqual(14 * 4);
    expect(hideableParts().map((part) => part.name)).not.toContain("cta");
  });

  it("the server takes a logged-in student's account details as they are", () => {
    const account = { name: "PGS Student", email: "asha@school.test", phone: "", country: "USA", courseLevel: "PhD", sourcePage: "/scholarship" };
    // Typed: the .test address and a missing phone are problems for Join the team.
    expect(validateJoinTeam({ ...account, referralInterest: "Introduce Students" }).ok).toBe(false);
    // From the account: no form rules for name, email and phone.
    expect(validateJoinTeam({ ...account, referralInterest: "Introduce Students" }, ["name", "email", "phone"]).ok).toBe(true);
    expect(validateScholarship(account, ["name", "email", "phone"]).ok).toBe(true);
  });

  it("the popup leaves out the contact rows the words API does not ask", () => {
    const names = (content: PopupContent) => content.fields.map((field) => field.name);
    expect(names(withPopupText(CONTENT.scholarship, { ...scholarship, ask: [] }))).toEqual([]);
    expect(names(withPopupText(CONTENT["join-team"], { ...POPUP_TEXT["join-team"].defaults, ask: ["phone"] }))).toEqual(["phone"]);
    // Without `ask` (not logged in, or the words did not load) every row is asked.
    expect(names(withPopupText(CONTENT.scholarship, scholarship))).toEqual(["name", "email", "phone"]);
    // A row that is not asked is never a problem in the browser.
    const loggedIn = withoutContact(CONTENT.scholarship, []);
    expect(loggedIn.validate({ name: "", email: "", phone: "", country: "USA", courseLevel: "PhD" })).toEqual({});
  });

  it("parts a popup has no words for start hidden", () => {
    expect(POPUP_TEXT["join-team"].defaults.shown).toMatchObject({ done_next: false, call: false, title: true });
  });

  it("uses saved words, and Figma's for a broken part", () => {
    const content = withText("scholarship", { tag: "scholarships for you", cta: "x".repeat(99), call_url: "javascript:alert(1)" });
    expect(content.brand.tag).toBe("scholarships for you");
    expect(content.cta).toBe("share update");
    expect(content.done.call).toEqual({ text: "Need to sort out the study journey?", link: "Book a free 15min clarity call", href: "/quick-call" });
    expect(withPopupText(CONTENT.scholarship, null).brand.title).toBe("#PGS");
  });

  it("phones show the sentence as one paragraph", () => {
    expect(withText("scholarship", { tagline: "one\ntwo" }).brand.tagline).toEqual({ wide: ["one", "two"], phone: ["one two"] });
    expect(withText("scholarship", { tagline: "one" }).brand.tagline).toEqual({ wide: ["one"] });
  });

  it("hides switched-off parts, even with words kept", () => {
    const content = withText("scholarship", {}, { title: false, note: false, question_1: false, done_next: false, call: false });
    expect(content.brand.title).toBe("");
    expect(isBlank(content.brand.note)).toBe(true);
    // A hidden dropdown is not in the popup and not required.
    expect(content.choices.map((choice) => choice.name)).toEqual(["courseLevel"]);
    expect(content.validate({ name: "Asha", email: "asha@example.com", phone: "", courseLevel: "PhD" })).toEqual({});
    expect(content.done.next).toEqual([]);
    expect(content.done.call).toBeUndefined();
    expect(content.brand.tag).toBe("scholarships Await");
  });

  it("hides a whole switch group", () => {
    expect(withText("loan-check", {}, { switch_question: false }).switches).toBeUndefined();
    expect(hiddenChoices("loan-check", { switch_question: false, question_1: false })).toEqual(["aiming", "country"]);
  });

  it("the server asks only what is shown", () => {
    const body = { name: "Asha", email: "asha@example.com", phone: "", country: "USA" };
    expect(validateScholarship(body).ok).toBe(false);
    const checked = validateScholarship({ ...body, courseLevel: "sneaked in" }, hiddenChoices("scholarship", { question_2: false }));
    expect(checked.ok && checked.value).toMatchObject({ country: "USA", courseLevel: null });
    const loan = validateLoanCheck({ ...body, aiming: ["Visa 101"] }, ["aiming", "country"]);
    expect(loan.ok && loan.value).toMatchObject({ aiming: [], country: null });
  });

  it("a hidden part may be empty; a shown part may not", () => {
    const empty = { title: "", call_text: "", call_link: "", call_url: "" };
    expect(checkPopupText("scholarship", { text: { ...scholarship.text, ...empty }, shown: { ...scholarship.shown, title: false, call: false } }).errors).toEqual({});
    expect(Object.keys(checkPopupText("scholarship", { text: { ...scholarship.text, ...empty }, shown: scholarship.shown }).errors).sort())
      .toEqual(["call_link", "call_text", "call_url", "title"]);
  });

  it("the send button cannot be hidden", () => {
    const result = checkPopupText("scholarship", { text: { ...scholarship.text, cta: "" }, shown: { ...scholarship.shown, cta: false } });
    expect(result.errors.cta).toBeTruthy();
    expect("cta" in result.shown).toBe(false);
  });

  it("keeps words within the room in the design", () => {
    const { errors } = checkPopupText("scholarship", {
      text: { ...scholarship.text, title: "#PGSX", note: "a\nb\nc\nd\ne", tagline: "x".repeat(81), done_title: "x\ny\nz", call_url: "//evil.example" },
      shown: scholarship.shown
    });
    expect(Object.keys(errors).sort()).toEqual(["call_url", "done_title", "note", "tagline", "title"]);
    expect(checkPopupText("scholarship", { text: { ...scholarship.text, tagline: `${"x".repeat(70)}\n${"y".repeat(70)}` }, shown: scholarship.shown }).errors.tagline)
      .toBe("Keep it to 130 characters in all.");
  });

  it("limits follow each popup's room", () => {
    const field = (key: PopupKey, name: string) => POPUP_TEXT[key].parts.flatMap((part) => part.fields).find((item) => item.name === name)!;
    expect([field("scholarship", "note").max, field("loan-check", "note").max, field("partnership", "note").max]).toEqual([13, 12, 14]);
    expect([field("scholarship", "done_title").max, field("join-team", "done_title").max]).toEqual([9, 11]);
    expect([field("scholarship", "done_next").max, field("rotation-enquiry", "done_next").max]).toEqual([300, 90]);
  });

  it("tidies spaces and blank lines", () => {
    const { text } = checkPopupText("scholarship", { text: { ...scholarship.text, tag: "  big \t  news ", note: "one\n\n\ntwo  ", done_next: "a\r\n\r\n\r\n\r\nb" } });
    expect(text.tag).toBe("big news");
    expect(text.note).toBe("one\ntwo");
    expect(text.done_next).toBe("a\n\nb");
  });

  it("allows only site pages and https links", () => {
    expect(["/contact", "/", "https://bookings.zoho.in/clarity"].every(safeLink)).toBe(true);
    expect(["//evil.example", "/\\evil", "http://x.example", "javascript:alert(1)", "https://u:p@x.example", "mailto:a@b.c"].some(safeLink)).toBe(false);
  });

  it("reads lists, **bold** (a bold phone number calls) and {small} words", () => {
    expect(blocksOf("Hi {small} there\n\n- one\n- two\n\nCall **9566566298** or **USCE**")).toEqual([
      { text: ["Hi ", { small: "small" }, " there"] },
      { list: ["one", "two"] },
      { text: ["Call ", { bold: "9566566298", href: "tel:+919566566298" }, " or ", { bold: "USCE" }] }
    ]);
  });
});
