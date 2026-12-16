"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { PopupKey } from "./popup-open";
import { PopupOptionsCard } from "./popup-options-card";
import { OPTION_LISTS, type OptionListKey, type PopupOption } from "./popup-registry";
import { PREVIEW_READY, type PopupPreviewMessage } from "./popup-preview-frame";
import { AUDIENCES, checkPopupText, POPUP_TEXT, TEXT_GROUPS, type Audience, type PopupWords, type TextField, type TextGroup } from "./popup-text";
import { CALL_POPUP_NAMES, checkQuickCallText, isQuickCall, QUICK_CALL_GROUPS, quickCallParts, type QuickCallKey } from "./quick-call-text";

type Step = string;
type Size = "desktop" | "phone";
type Result = Partial<PopupWords> & { ok?: boolean; message?: string; updatedAt?: string | null; errors?: Record<string, string> };

/** The frame is drawn at a real screen size, then shrunk to fit the card. */
const SCREENS: Record<Size, { width: number; height: number }> = {
  desktop: { width: 1000, height: 600 },
  phone: { width: 390, height: 844 }
};

/** The preview's screens, and the tabs (groups of parts) each one shows. */
type Screen = { key: string; label: string; groups: TextGroup[] };
const FORM_SCREENS: Screen[] = [
  { key: "form", label: "Form", groups: ["left", "form"] },
  { key: "done", label: "After sending", groups: ["done"] }
];
/** Quick Call: who sees which screen (quick-call-text.ts). */
const QUICK_CALL_SCREENS: Record<Audience, Screen[]> = {
  anonymous: [
    { key: "form", label: "Details", groups: ["left", "form"] },
    { key: "ready", label: "Ready to book", groups: ["ready"] },
    { key: "calendar", label: "Calendar", groups: ["calendar"] },
    { key: "booked", label: "Booked", groups: ["done"] }
  ],
  standard: [
    { key: "ready", label: "Ready to book", groups: ["ready"] },
    { key: "calendar", label: "Calendar", groups: ["calendar"] },
    { key: "booked", label: "Booked", groups: ["done"] }
  ],
  premium: [{ key: "premium", label: "Already in Premium", groups: ["left", "premium"] }]
};

function savedAt(value: string | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

/** "12 / 26": characters used and the most the design has room for (the longest line, for one-line-per-row boxes). */
function countOf(field: TextField, value: string): { used: number; over: boolean; text: string } {
  const used = field.kind === "lines" ? Math.max(0, ...value.split("\n").map((row) => row.trim().length)) : value.trim().length;
  const rows = field.kind === "lines" ? value.split("\n").filter((row) => row.trim()).length : 0;
  const rowsOver = Boolean(field.maxLines && field.kind === "lines" && rows > field.maxLines);
  const text = field.kind === "lines"
    ? `Longest line ${used} / ${field.max} characters${field.maxLines ? ` · ${rows} / ${field.maxLines} lines` : ""}`
    : `${used} / ${field.max} characters`;
  return { used, over: used > field.max || rowsOver, text };
}

function sameWords(a: PopupWords, b: PopupWords): boolean {
  return JSON.stringify(a.text) === JSON.stringify(b.text) && JSON.stringify(a.shown) === JSON.stringify(b.shown);
}

/** /ops/popups: change a popup's words, show or hide each part, and see the real popup change as you type. */
export function PopupTextCard({ popup, audience, initial, updatedAt: initialUpdatedAt, lists }: {
  popup: PopupKey | QuickCallKey;
  /** Whose words: not logged in, Standard or Premium. */
  audience: Audience;
  initial: PopupWords;
  updatedAt: string | null;
  /** The dropdown options of this popup, shown under their questions. */
  lists: Partial<Record<OptionListKey, PopupOption[]>>;
}) {
  const quick = isQuickCall(popup);
  const spec = quick ? { title: CALL_POPUP_NAMES[popup as QuickCallKey], parts: quickCallParts(audience) } : POPUP_TEXT[popup as PopupKey]!;
  const screens = quick ? QUICK_CALL_SCREENS[audience] : FORM_SCREENS;
  const GROUPS = screens.flatMap((screen) => screen.groups);
  const groupLabel = (group: TextGroup) =>
    quick ? QUICK_CALL_GROUPS.find((entry) => entry.group === group)?.label ?? group : TEXT_GROUPS[group as keyof typeof TEXT_GROUPS];
  const check = (input: PopupWords) => (quick ? checkQuickCallText(audience, input) : checkPopupText(popup as PopupKey, input));
  const uid = useId();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState(initial);
  const [words, setWords] = useState(initial);
  const [updatedAt, setUpdatedAt] = useState(initialUpdatedAt);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState<Step>(screens[0].key);
  const [tab, setTab] = useState<TextGroup>(screens[0].groups[0]);
  const [size, setSize] = useState<Size>("desktop");
  const [scale, setScale] = useState(0.5);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  /** Options are saved at once; the preview opens again to show them. */
  const [frameVersion, setFrameVersion] = useState(0);
  const changed = !sameWords(words, saved);
  const screen = SCREENS[size];

  const send = useCallback(() => {
    const message: PopupPreviewMessage = { type: "pgs-popup-preview", words, step };
    frameRef.current?.contentWindow?.postMessage(message, window.location.origin);
  }, [words, step]);

  useEffect(send, [send]);

  // The frame says when it is ready, then gets the words typed so far.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if ((event.data as { type?: string } | null)?.type === PREVIEW_READY) send();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);

  // The most height the editor may take: the rest of the screen (0 = no limit, on narrow screens).
  const [room, setRoom] = useState(0);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const body = bodyRef.current;
    if (!box || !body) return;
    const fit = () => {
      // The preview may be as tall as the room left under its buttons, so the card never grows past the screen.
      const below = room ? room - (box.getBoundingClientRect().top - body.getBoundingClientRect().top) : (size === "phone" ? 760 : 600);
      setScale(Math.min(1, box.clientWidth / screen.width, Math.max(200, below) / screen.height));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [screen.width, screen.height, size, room]);

  // The card fits its words; when they are longer than the screen, only the words scroll and Save stays in view.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const wide = window.matchMedia("(min-width: 1001px)");
    const measure = () => {
      if (!wide.matches) { setRoom(0); return; }
      const pane = body.closest(".ops-system-main");
      if (!pane) return;
      const paneTop = pane.getBoundingClientRect().top;
      const rect = body.getBoundingClientRect();
      const bodyTop = rect.top - paneTop + pane.scrollTop;
      // Padding and margins under the editor, up to the scrolling pane.
      let after = 0;
      for (let node: Element | null = body; node && node !== pane; node = node.parentElement) {
        const style = getComputedStyle(node);
        after += parseFloat(style.marginBottom) + (node === body ? 0 : parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth));
      }
      setRoom(Math.max(320, Math.floor(pane.clientHeight - bodyTop - after)));
    };
    measure();
    window.addEventListener("resize", measure);
    wide.addEventListener("change", measure);
    return () => { window.removeEventListener("resize", measure); wide.removeEventListener("change", measure); };
  }, []);

  function change(name: string, value: string) {
    setWords((current) => ({ ...current, text: { ...current.text, [name]: value } }));
    setStatus(null);
    if (errors[name]) setErrors((current) => ({ ...current, [name]: "" }));
  }

  function toggle(part: string, fields: readonly TextField[], show: boolean) {
    setWords((current) => ({ ...current, shown: { ...current.shown, [part]: show } }));
    setStatus(null);
    // Hidden words need nothing; their red messages go.
    if (!show) setErrors((current) => ({ ...current, ...Object.fromEntries(fields.map(({ name }) => [name, ""])) }));
  }

  /** One tab at a time; the preview shows the screen the tab belongs to. */
  function openTab(group: TextGroup) {
    setTab(group);
    setStep(screens.find((screen) => screen.groups.includes(group))?.key ?? screens[0].key);
  }

  /** The preview's screen buttons move to a tab of that screen. */
  function showStep(value: Step) {
    setStep(value);
    const screen = screens.find(({ key }) => key === value);
    if (screen && !screen.groups.includes(tab)) setTab(screen.groups[0]);
  }

  function groupOf(field: string): TextGroup {
    return spec.parts.find((part) => part.fields.some(({ name }) => name === field))?.group ?? GROUPS[0];
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const to = event.key === "Home" ? 0 : event.key === "End" ? GROUPS.length - 1 : move ? (index + move + GROUPS.length) % GROUPS.length : -1;
    if (to < 0) return;
    event.preventDefault();
    openTab(GROUPS[to]);
    document.getElementById(`${uid}-tab-${GROUPS[to]}`)?.focus();
  }

  async function save() {
    const checked = check(words);
    if (Object.keys(checked.errors).length) {
      setErrors(checked.errors);
      setStatus({ ok: false, text: "Check the words marked in red." });
      const first = spec.parts.flatMap((part) => part.fields).find(({ name }) => checked.errors[name]);
      if (first) {
        // Open the tab with the first problem, then put the cursor there once it is drawn.
        openTab(groupOf(first.name));
        requestAnimationFrame(() => document.getElementById(`${uid}-field-${first.name}`)?.focus());
      }
      return;
    }
    setBusy(true);
    setStatus(null);
    let result: Result;
    try {
      const response = await fetch(`/api/admin/popup-text/${popup}?audience=${audience}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: checked.text, shown: checked.shown })
      });
      result = (await response.json().catch(() => ({}))) as Result;
      result.ok = response.ok && result.ok !== false;
    } catch {
      result = { ok: false, message: "Network problem. Check your connection and try again." };
    }
    setBusy(false);
    if (!result.ok || !result.text || !result.shown) {
      if (result.errors) setErrors(result.errors);
      setStatus({ ok: false, text: result.message ?? "Unable to save. Please try again." });
      return;
    }
    const next = { text: result.text, shown: result.shown };
    setSaved(next);
    setWords(next);
    setUpdatedAt(result.updatedAt ?? null);
    setErrors({});
    setStatus({ ok: true, text: "Saved. Visitors see the new words the next time they open the popup." });
  }

  /** A part with one box: the part's name is the box's label, not shown twice. */
  function renderField(field: TextField, single: boolean) {
    const id = `${uid}-field-${field.name}`;
    const error = errors[field.name];
    const many = field.kind === "lines" || field.kind === "paragraphs";
    const value = words.text[field.name] ?? "";
    const count = countOf(field, value);
    const describedBy = [`${id}-count`, field.help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ");
    const props = {
      id,
      className: "ops-lms-input",
      value,
      "aria-invalid": error || count.over ? true : undefined,
      "aria-describedby": describedBy,
      onChange: (event: { target: { value: string } }) => change(field.name, event.target.value)
    };
    return (
      <div className="ops-lms-field ops-popup-text__field" key={field.name}>
        {single ? null : (
          <label htmlFor={id}>
            {field.label}
          </label>
        )}
        {many ? (
          <textarea {...props} rows={field.kind === "paragraphs" ? 6 : Math.max(2, field.maxLines ?? 2)} />
        ) : (
          <input {...props} type={field.kind === "link" ? "url" : "text"} maxLength={field.max} />
        )}
        <small id={`${id}-count`} className={`ops-popup-text__count${count.over ? " is-over" : ""}`}>
          {count.text}{count.over ? ": too long for the design" : ""}
        </small>
        {field.help ? <small id={`${id}-help`}>{field.help}</small> : null}
        {error ? <p className="ops-lms-error" id={`${id}-error`}>{error}</p> : null}
      </div>
    );
  }

  return (
    <section className="ops-lms-card ops-popup-text" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`} className="sr-only">Words and options</h2>
      <p className="ops-popup-text__intro">{quick
        ? "Untick a part to hide it; a ticked part needs its words. Phones use the desktop words. The calendar itself is Zoho’s page: its slots and words are changed in Zoho Bookings."
        : "Untick a part to hide it; a ticked part needs its words. Phones use the desktop words. Dropdown options are the same for all three audiences."}</p>

      <div className="ops-popup-text__body" ref={bodyRef} style={room ? ({ "--popup-room": `${room}px` } as CSSProperties) : undefined}>
        {/* Not a <form>: the option lists inside have their own forms. */}
        <div className="ops-popup-text__form">
          <div className="ops-popup-text__tabs" role="tablist" aria-label="Parts of the popup">
            {GROUPS.map((group, index) => {
              const problems = spec.parts.filter((part) => part.group === group).flatMap((part) => part.fields).filter(({ name }) => errors[name]).length;
              return (
                <button
                  type="button"
                  role="tab"
                  key={group}
                  id={`${uid}-tab-${group}`}
                  aria-selected={tab === group}
                  aria-controls={`${uid}-panel-${group}`}
                  tabIndex={tab === group ? 0 : -1}
                  onClick={() => openTab(group)}
                  onKeyDown={(event) => onTabKey(event, index)}
                >
                  {groupLabel(group)}
                  {problems ? <span className="ops-popup-text__badge" aria-label={`${problems} to fix`}>{problems}</span> : null}
                </button>
              );
            })}
          </div>
          <div className="ops-popup-text__scroll">
          {GROUPS.filter((group) => group === tab).map((group) => (
            <fieldset key={group} role="tabpanel" id={`${uid}-panel-${group}`} aria-labelledby={`${uid}-tab-${group}`}>
              <legend className="sr-only">{groupLabel(group)}</legend>
              {spec.parts.filter((part) => part.group === group).map((part) => {
                const shown = part.fixed || words.shown[part.name] !== false;
                const single = part.fields.length === 1;
                const options = part.fields.flatMap((field) => (field.options && lists[field.options] ? [field.options] : []));
                return (
                  <div className={`ops-popup-text__part${shown ? "" : " is-hidden"}`} key={part.name}>
                    <div className="ops-popup-text__part-head">
                      {single && shown ? <label htmlFor={`${uid}-field-${part.fields[0].name}`}>{part.label}</label> : <span>{part.label}</span>}
                      {part.fixed ? (
                        <span className="ops-popup-text__always">Always shown</span>
                      ) : (
                        <label className="ops-popup-text__toggle">
                          <input
                            type="checkbox"
                            role="switch"
                            checked={shown}
                            aria-label={`Show ${part.label}`}
                            onChange={(event) => toggle(part.name, part.fields, event.target.checked)}
                          />
                        </label>
                      )}
                    </div>
                    {shown ? part.fields.map((field) => renderField(field, single)) : <p className="ops-popup-text__off">{part.choice ? "This dropdown is not in the popup, so visitors are not asked. Your words and options are kept for when you switch it on again." : "Hidden in the popup. Your words are kept for when you switch it on again."}</p>}
                    {/* A hidden dropdown is not in the popup, so its options are not shown either. */}
                    {(shown ? options : []).map((list) => (
                      <PopupOptionsCard
                        key={list}
                        popupKey={list}
                        popup={OPTION_LISTS[list]}
                        initial={lists[list]!}
                        embedded
                        onSaved={() => setFrameVersion((version) => version + 1)}
                      />
                    ))}
                  </div>
                );
              })}
            </fieldset>
          ))}
          </div>
          <div className="ops-popup-text__savebar">
            <div className="ops-popup-text__actions">
              <button type="button" className="ops-lms-btn" disabled={busy || !changed} onClick={() => void save()}>{busy ? "Saving…" : "Save words"}</button>
              <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy || !changed}
                onClick={() => { setWords(saved); setErrors({}); setStatus(null); }}>Undo changes</button>
            </div>
            <p className={`ops-lms-status${status?.ok ? " ops-lms-status--ok" : ""}`} role="status">{status?.text}</p>
            {updatedAt ? <p className="ops-popup-text__saved">Last saved {savedAt(updatedAt)}.</p> : null}
          </div>
        </div>

        <div className="ops-popup-text__preview">
          <div className="ops-popup-text__controls">
          <div className="ops-popup-text__switch" role="group" aria-label="Screen">
            {screens.map(({ key, label }) => (
              <button type="button" key={key} aria-pressed={step === key} onClick={() => showStep(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="ops-popup-text__switch" role="group" aria-label="Screen size">
            {(["desktop", "phone"] as const).map((value) => (
              <button type="button" key={value} aria-pressed={size === value} onClick={() => setSize(value)}>
                {value === "desktop" ? "Desktop" : "Phone"}
              </button>
            ))}
          </div>
          </div>
          <p className="ops-popup-text__note">Live preview. Save words to publish them; dropdown options save at once.</p>
          <div className="ops-popup-text__stage" ref={boxRef}>
            <div className="ops-popup-text__screen" style={{ width: screen.width * scale, height: screen.height * scale }}>
              <iframe
                ref={frameRef}
                key={`${size}-${frameVersion}`}
                title={`${spec.title} preview, ${AUDIENCES[audience].label}, ${size}`}
                src={`/popup-preview/${popup}?audience=${audience}`}
                width={screen.width}
                height={screen.height}
                style={{ transform: `scale(${scale})` }}
                onLoad={send}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
