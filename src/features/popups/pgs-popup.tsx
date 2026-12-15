"use client";

/**
 * The one website popup design. What it says, asks and sends comes from `content`.
 * Figma popup-pgs-for-development: the node ids are in each content file; dropdown states 0:860 to 0:1025.
 */
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { PopupDropdown } from "./popup-dropdown";
import { QUICK_CALL_HREF, type PopupBlock, type PopupContent, type PopupErrors, type PopupField, type PopupLabel, type PopupText, type PopupValues } from "./popup-content";
import { openPopup } from "./popup-open";
import { isBlank } from "./popup-text";
import { fetchPopupContent } from "./popup-text-client";
import "./pgs-popup.css";

const ART = "/assets/img/popups";
const PHONE = "(max-width: 600px)";

/** The options of each dropdown, in the order of content.choices. */
type Lists = { choices: string[][]; switches: string[] };

async function fetchOptions(list: string): Promise<string[]> {
  const response = await fetch(`/api/popups/${list}`, { cache: "no-store" });
  const data = (await response.json()) as { options?: string[] };
  if (!response.ok || !data.options?.length) throw new Error("No options.");
  return data.options;
}

function emptyValues(content: PopupContent): PopupValues {
  return Object.fromEntries([...content.fields.map((field) => [field.name, ""]), ...content.choices.map((choice) => [choice.name, ""])]);
}

/** Super Admin preview (/popup-preview): shows one screen, never sends and never closes. */
export type PopupPreview = { step: "form" | "done" };

export function PgsPopup({ content, openCount, preview }: { content: PopupContent; openCount: number; preview?: PopupPreview }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const [ownStep, setStep] = useState<"form" | "done">("form");
  const step = preview?.step ?? ownStep;
  const [values, setValues] = useState<PopupValues>(() => emptyValues(content));
  const [errors, setErrors] = useState<PopupErrors>({});
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lists, setLists] = useState<Lists | null>(null);
  const [listsFailed, setListsFailed] = useState(false);
  /** Switches start on (Figma), so only the ones turned off are remembered. */
  const [switchedOff, setSwitchedOff] = useState<string[]>([]);
  /** The "after sending" words as saved when the form was sent: an admin may have changed them since the popup opened. */
  const [freshDone, setFreshDone] = useState<PopupContent["done"] | null>(null);
  const { choices, switches } = content;

  const loadLists = useCallback(async () => {
    try {
      const [options, aims] = await Promise.all([
        Promise.all(choices.map((choice) => fetchOptions(choice.list))),
        switches ? fetchOptions(switches.list) : []
      ]);
      setLists({ choices: options, switches: aims });
      setListsFailed(false);
      // Keep the visitor's choice if it is still offered; otherwise start on the first one.
      setValues((current) => {
        const next = { ...current };
        choices.forEach(({ name }, index) => {
          const offered = options[index] ?? [];
          if (!offered.includes(next[name] ?? "")) next[name] = offered[0] ?? "";
        });
        return next;
      });
    } catch {
      setListsFailed(true);
    }
  }, [choices, switches]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    // The site shrinks <html> with `zoom`. The popup undoes it, so its sizes are the Figma pixels.
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("zoom"));
    dialog.style.setProperty("--zoom", String(zoom > 0 ? zoom : 1));
    dialog.showModal();
    void loadLists();
  }, [openCount, loadLists]);

  const close = () => {
    if (!preview) dialogRef.current?.close();
  };

  /** After a sent form, the next open starts fresh. A half-filled form is kept. */
  function onClosed() {
    if (step !== "done") return;
    setStep("form");
    setValues(emptyValues(content));
    setSwitchedOff([]);
    setFreshDone(null);
    setErrors({});
    setStatus("");
  }

  function update(name: string, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || preview) return;
    const problems = content.validate(values);
    if (Object.values(problems).some(Boolean)) {
      setErrors(problems);
      setStatus("");
      const first = content.fields.find((field) => problems[field.name]);
      if (first) document.getElementById(`${uid}-${first.name}`)?.focus();
      return;
    }
    setSubmitting(true);
    setStatus("");
    // Fetched while the form is sent, so the next screen does not wait longer.
    const latest = fetchPopupContent(content.key);
    try {
      const response = await fetch(content.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...values,
          ...(switches ? { [switches.name]: lists?.switches.filter((label) => !switchedOff.includes(label)) } : {}),
          sourcePage: window.location.pathname,
          website: honeypotRef.current?.value ?? ""
        })
      });
      const result = (await response.json().catch(() => ({}))) as { message?: string; errors?: PopupErrors };
      if (!response.ok) {
        if (result.errors) setErrors(result.errors);
        setStatus(result.message ?? "We could not send your details. Please try again.");
        // An option was removed while the popup was open: show the current lists.
        if ([...choices, ...(switches ? [switches] : [])].some(({ name }) => result.errors?.[name])) void loadLists();
        return;
      }
      const fresh = await latest;
      if (fresh) setFreshDone(fresh.done);
      setStep("done");
    } catch {
      setStatus("No connection. Check your internet and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const { brand } = content;
  const done = (!preview && freshDone) || content.done;
  const loadError = listsFailed && !lists ? (
    <p className="pgs-popup__error" role="alert">
      The options did not load.{" "}
      <button type="button" className="pgs-popup__retry" onClick={() => void loadLists()}>Try again</button>
    </p>
  ) : null;

  return (
    <dialog
      ref={dialogRef}
      className="pgs-popup"
      data-popup={content.key}
      aria-labelledby={`${uid}-title`}
      aria-label={isBlank(step === "form" ? content.brand.title : content.done.title) ? "Popup" : undefined}
      onClose={onClosed}
      onCancel={(event) => {
        if (preview) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
    >
      {step === "form" ? (
        <div className="pgs-popup__card">
          <div className="pgs-popup__brand">
            <div className="pgs-popup__head">
              {/* A Super Admin can hide any of these words (popup-text.ts). */}
              {brand.title ? <p className="pgs-popup__title" id={`${uid}-title`}>{brand.title}</p> : null}
              {isBlank(brand.tag) ? null : <p className="pgs-popup__tag"><Label label={brand.tag} /></p>}
              {brand.title ? <img className="pgs-popup__heart" src="/assets/img/heart.gif" alt="" /> : null}
            </div>
            {isBlank(brand.tagline) ? null : <p className="pgs-popup__tagline"><Text text={brand.tagline} /></p>}
            {isBlank(brand.note) ? null : <div className="pgs-popup__note">
              <span className="pgs-popup__arrow" aria-hidden="true">
                <picture>
                  <source media={PHONE} srcSet={`${ART}/arrow-small.svg`} />
                  <img src={`${ART}/arrow-wide.svg`} alt="" />
                </picture>
              </span>
              <span><Text text={brand.note} /></span>
            </div>}
            <img className="pgs-popup__art" src={brand.art} alt="" />
          </div>

          <form className="pgs-popup__form" noValidate onSubmit={submit}>
            {content.fields.map((field) => (
              <Field
                key={field.name}
                id={`${uid}-${field.name}`}
                field={field}
                value={values[field.name] ?? ""}
                error={errors[field.name]}
                onChange={(value) => update(field.name, value)}
                onBlur={() => {
                  if (values[field.name]) setErrors((current) => ({ ...current, [field.name]: content.validate(values)[field.name] }));
                }}
              />
            ))}

            {switches ? (
              <div className="pgs-popup__switches" role="group" aria-labelledby={`${uid}-switches-label`}>
                <span className="pgs-popup__question" id={`${uid}-switches-label`}>{switches.question}</span>
                {choices.length ? null : loadError}
                {(lists?.switches ?? []).map((label) => (
                  <label className="pgs-popup__switch" key={label}>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={!switchedOff.includes(label)}
                      onChange={(event) => {
                        const on = event.target.checked;
                        setSwitchedOff((current) => (on ? current.filter((item) => item !== label) : [...current, label]));
                      }}
                    />
                    <span><SwitchLabel label={label} /></span>
                  </label>
                ))}
              </div>
            ) : null}

            {choices.map((choice, index) => (
              <div className="pgs-popup__pick" key={choice.name}>
                {isBlank(choice.question) ? (
                  <span className="pgs-popup__sr" id={`${uid}-${choice.name}-label`}>Choose an option</span>
                ) : (
                  <span className="pgs-popup__question" id={`${uid}-${choice.name}-label`}><Label label={choice.question} /></span>
                )}
                {loadError ?? (
                  <PopupDropdown
                    id={`${uid}-${choice.name}`}
                    labelId={`${uid}-${choice.name}-label`}
                    options={lists?.choices[index] ?? null}
                    value={values[choice.name] ?? ""}
                    onChange={(value) => update(choice.name, value)}
                  />
                )}
                {errors[choice.name] ? <p className="pgs-popup__error">{errors[choice.name]}</p> : null}
              </div>
            ))}

            {/* Honeypot: hidden from people and screen readers. */}
            <input ref={honeypotRef} className="pgs-popup__hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />

            <button type="submit" className="pgs-popup__cta" disabled={submitting || !lists}>
              {submitting ? "sending…" : <Label label={content.cta} />}
              <picture>
                <source media={PHONE} srcSet={`${ART}/return-small.svg`} />
                <img src={`${ART}/return-wide.svg`} alt="" />
              </picture>
            </button>
            <p className="pgs-popup__status" role="status" aria-live="polite">{status}</p>
          </form>
          <CloseButton onClick={close} lightOnPhone />
        </div>
      ) : (
        <div className="pgs-popup__card pgs-popup__card--done">
          <div className="pgs-popup__done">
            {isBlank(done.title) ? null : (
              <h2 className="pgs-popup__done-title" id={`${uid}-title`}>
                <img src={`${ART}/check.svg`} alt="" />
                <span><Lines lines={done.title} /></span>
              </h2>
            )}
            <img className="pgs-popup__done-art" src={done.art} alt="" />
            {isBlank(done.line) ? null : <p className="pgs-popup__done-line"><Text text={done.line} /></p>}
          </div>
          {done.next?.length ? (
            <div className={`pgs-popup__next${done.nextLarge ? " pgs-popup__next--large" : ""}`}>
              {done.next.map((block, index) => <Block block={block} key={index} />)}
            </div>
          ) : null}
          {done.call ? (
            <div className="pgs-popup__call">
              <img className="pgs-popup__call-heart" src="/assets/img/heart.gif" alt="" />
              <p>{done.call.text}</p>
              <Link
                href={done.call.href}
                onClick={(event) => {
                  close();
                  // The clarity call is booked in the Quick Call popup, on this page.
                  if (done.call?.href === QUICK_CALL_HREF && !preview) {
                    event.preventDefault();
                    openPopup("quick-call");
                  }
                }}
              >
                {done.call.link}
              </Link>
            </div>
          ) : null}
          <CloseButton onClick={close} />
        </div>
      )}
    </dialog>
  );
}

function Lines({ lines }: { lines: readonly string[] }) {
  return lines.map((line) => <span className="pgs-popup__line" key={line}>{line} </span>);
}

function Text({ text }: { text: PopupText }) {
  if (!text.phone) return <Lines lines={text.wide} />;
  return (
    <>
      <span className="pgs-popup__on-wide"><Lines lines={text.wide} /></span>
      <span className="pgs-popup__on-phone"><Lines lines={text.phone} /></span>
    </>
  );
}

function Label({ label }: { label: PopupLabel }) {
  if (typeof label === "string") return label;
  return (
    <>
      <span className="pgs-popup__on-wide">{label.wide}</span>
      <span className="pgs-popup__on-phone">{label.phone}</span>
    </>
  );
}

/** Words in (brackets) get their own element, so a popup can drop them on phones (Figma, rotation enquiry). */
function SwitchLabel({ label }: { label: string }) {
  return label.split(/(\s*\([^)]*\))/).map((part, index) => (index % 2 ? <span className="pgs-popup__bracket" key={index}>{part}</span> : part));
}

function Block({ block }: { block: PopupBlock }) {
  if ("list" in block) return <ul>{block.list.map((item) => <li key={item}>{item}</li>)}</ul>;
  return (
    <p>
      {block.text.map((piece, index) => {
        if (typeof piece === "string") return piece;
        if ("small" in piece) return <i className="pgs-popup__small" key={index}>{piece.small}</i>;
        return <b key={index}>{piece.href ? <a href={piece.href}>{piece.bold}</a> : piece.bold}</b>;
      })}
    </p>
  );
}

function CloseButton({ onClick, lightOnPhone = false }: { onClick: () => void; lightOnPhone?: boolean }) {
  return (
    <button type="button" className="pgs-popup__close" aria-label="Close" onClick={onClick}>
      <picture>
        {lightOnPhone ? <source media={PHONE} srcSet={`${ART}/close-light.svg`} /> : null}
        <img src={`${ART}/close-dark.svg`} alt="" />
      </picture>
    </button>
  );
}

function Field({ id, field, value, error, onChange, onBlur }: {
  id: string;
  field: PopupField;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  const describedBy = [field.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    // Clicking anywhere on the row puts the cursor in the input.
    <div
      className={`pgs-popup__field${error ? " is-invalid" : ""}`}
      onMouseDown={(event) => {
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        document.getElementById(id)?.focus();
      }}
    >
      <label htmlFor={id}>
        {field.label}
        {field.optional ? null : <span className="pgs-popup__req" aria-hidden="true"> *</span>}
      </label>
      <span className="pgs-popup__input">
        <input
          id={id}
          name={field.name}
          type={field.type}
          autoComplete={field.autoComplete}
          maxLength={field.maxLength}
          value={value}
          aria-required={!field.optional}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(field.clean(event.target.value))}
          onBlur={onBlur}
        />
        {field.hint ? (
          <span className="pgs-popup__hint" id={`${id}-hint`} hidden={Boolean(value)}>
            {field.hint.map((part) => <span key={part}>{part} </span>)}
          </span>
        ) : null}
      </span>
      {error ? <span className="pgs-popup__error" id={`${id}-error`}>{error}</span> : null}
    </div>
  );
}
