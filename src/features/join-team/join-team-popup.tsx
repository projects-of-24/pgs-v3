"use client";

/**
 * Join the Team popup (#PGS Referral Access) — footer "Join The Team!".
 * Figma: all-pages-v6 (pop-up) · referral popup 20081:11249 · post-submit 20669:12473.
 * Desk/iPad = two columns (purple brand panel | form); phone ≤600 = stacked.
 * Text sizes follow Figma by owner decision (2026-12-02) — documented exception
 * in docs/PGS-PUBLIC-DESIGN-SYSTEM.md.
 *
 * Open from anywhere: window.dispatchEvent(new Event(JOIN_TEAM_OPEN_EVENT)).
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_REFERRAL_INTEREST,
  emailError,
  NAME_MAX_LENGTH,
  nameError,
  phoneError,
  REFERRAL_INTERESTS,
  validateJoinTeam,
  type JoinTeamFieldErrors,
  type ReferralInterest
} from "./join-team-fields";
import "./join-team-popup.css";

export const JOIN_TEAM_OPEN_EVENT = "pgs:join-team-open";

type Values = { name: string; email: string; phone: string; referralInterest: ReferralInterest };
const EMPTY: Values = { name: "", email: "", phone: "", referralInterest: DEFAULT_REFERRAL_INTEREST };

export function openJoinTeamPopup() {
  window.dispatchEvent(new Event(JOIN_TEAM_OPEN_EVENT));
}

export function JoinTeamPopup() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<"form" | "done">("form");
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<JoinTeamFieldErrors>({});
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const uid = useId();
  const ids = { title: `${uid}-title`, name: `${uid}-name`, email: `${uid}-email`, phone: `${uid}-phone`, interest: `${uid}-interest` };

  const open = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    setStep((current) => {
      if (current === "done") {
        setValues(EMPTY);
        setErrors({});
        setStatus("");
        return "form";
      }
      return current;
    });
    dialog.showModal();
  }, []);

  const close = useCallback(() => dialogRef.current?.close(), []);

  useEffect(() => {
    window.addEventListener(JOIN_TEAM_OPEN_EVENT, open);
    return () => window.removeEventListener(JOIN_TEAM_OPEN_EVENT, open);
  }, [open]);

  function update<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const payload = { ...values, sourcePage: window.location.pathname, website: honeypotRef.current?.value ?? "" };
    const checked = validateJoinTeam(payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      setStatus("");
      const firstKey = (["name", "email", "phone"] as const).find((key) => checked.errors[key]);
      if (firstKey) document.getElementById(ids[firstKey])?.focus();
      return;
    }
    setSubmitting(true);
    setStatus("");
    try {
      const response = await fetch("/api/join-team", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = (await response.json().catch(() => ({}))) as { message?: string; errors?: JoinTeamFieldErrors };
      if (!response.ok) {
        if (result.errors) setErrors(result.errors);
        setStatus(result.message ?? "We could not send your details. Please try again.");
        return;
      }
      setStep("done");
    } catch {
      setStatus("No connection. Check your internet and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="pgs-jt"
      aria-labelledby={ids.title}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
    >
      {step === "form" ? (
        <div className="pgs-jt__card">
          <div className="pgs-jt__brand">
            <button type="button" className="pgs-jt__close pgs-jt__close--brand" aria-label="Close" onClick={close}>
              <CloseIcon />
            </button>
            <div className="pgs-jt__logo">
              <span className="pgs-jt__hash" id={ids.title}>#PGS</span>
              <img className="pgs-jt__heart" src="/assets/img/heart.gif" alt="" width={22} height={22} />
            </div>
            <p className="pgs-jt__tag">Referral access</p>
            <p className="pgs-jt__tagline">Lets do some projects</p>
            <div className="pgs-jt__scale">
              <img src="/assets/img/arrow-modal.png" alt="" width={44} height={32} />
              <span>lets<br />scale</span>
            </div>
            <img className="pgs-jt__bump" src="/assets/img/bump.png" alt="" width={180} height={92} />
          </div>

          <form className="pgs-jt__form" noValidate onSubmit={submit}>
            <button type="button" className="pgs-jt__close pgs-jt__close--form" aria-label="Close" onClick={close}>
              <CloseIcon />
            </button>

            <Field id={ids.name} label="Enter Name" error={errors.name}>
              <input id={ids.name} name="name" autoComplete="name" maxLength={NAME_MAX_LENGTH} value={values.name}
                aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? `${ids.name}-error` : undefined} onChange={(e) => update("name", e.target.value.replace(/[^\p{L}\s]/gu, ""))}
                onBlur={() => values.name && setErrors((c) => ({ ...c, name: nameError(values.name.replace(/\s+/g, " ").trim()) || undefined }))} />
            </Field>
            <Field id={ids.email} label="Email" error={errors.email}>
              <input id={ids.email} name="email" type="email" autoComplete="email" maxLength={254} value={values.email}
                aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? `${ids.email}-error` : undefined} onChange={(e) => update("email", e.target.value.trim())}
                onBlur={() => values.email && setErrors((c) => ({ ...c, email: emailError(values.email.toLowerCase()) || undefined }))} />
            </Field>
            <Field id={ids.phone} label="Phone" hint="(Whatsapp number preffered)" error={errors.phone}>
              <input id={ids.phone} name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={32} value={values.phone}
                aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? `${ids.phone}-error` : undefined} onChange={(e) => update("phone", e.target.value.replace(/[^\d+\s()-]/g, ""))}
                onBlur={() => values.phone && setErrors((c) => ({ ...c, phone: phoneError(values.phone.trim()) || undefined }))} />
            </Field>

            <div className="pgs-jt__pick">
              <span className="pgs-jt__question" id={`${ids.interest}-label`}>What kind of referral you are interested in?</span>
              <ReferralPicker
                id={ids.interest}
                labelId={`${ids.interest}-label`}
                value={values.referralInterest}
                onChange={(value) => update("referralInterest", value)}
              />
            </div>

            {/* Honeypot — hidden from people and screen readers. */}
            <input ref={honeypotRef} className="pgs-jt__hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />

            <button type="submit" className="pgs-jt__cta" disabled={submitting}>
              {submitting ? "SENDING…" : "LETS CONNECT"} <span aria-hidden="true">↩</span>
            </button>
            <p className="pgs-jt__status" role="status" aria-live="polite">{status}</p>
          </form>
        </div>
      ) : (
        <div className="pgs-jt__card pgs-jt__card--done">
          <button type="button" className="pgs-jt__close pgs-jt__close--done" aria-label="Close" onClick={close}>
            <CloseIcon />
          </button>
          <div className="pgs-jt__done">
            <h2 className="pgs-jt__done-title" id={ids.title}>
              <img src="/assets/img/check-12.png" alt="" width={24} height={24} />
              <span>Hi future team member</span>
            </h2>
            <img className="pgs-jt__peace" src="/assets/img/okk.png" alt="" width={80} height={80} />
            <p className="pgs-jt__soon">We will connect with you soon</p>
          </div>
        </div>
      )}
    </dialog>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    // Clicking anywhere on the row (error text, underline, padding) puts the cursor in the input.
    <div
      className={`pgs-jt__field${error ? " is-invalid" : ""}`}
      onMouseDown={(event) => {
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        document.getElementById(id)?.focus();
      }}
    >
      <label htmlFor={id}>
        {label} <span className="pgs-jt__req" aria-hidden="true">*</span>
        {hint ? <span className="pgs-jt__hint"> {hint}</span> : null}
      </label>
      {children}
      {error ? <span className="pgs-jt__error" id={`${id}-error`}>{error}</span> : null}
    </div>
  );
}

/**
 * Figma dropdown variants (referral popup): closed = selected value in the yellow box;
 * open = the yellow box grows to list all options; hover = light band; keyboard
 * focus = darker band; pressed = black band, white text. A native <select> list is
 * drawn by the OS and cannot show these, so this is an ARIA listbox.
 */
function ReferralPicker({ id, labelId, value, onChange }: {
  id: string;
  labelId: string;
  value: ReferralInterest;
  onChange: (value: ReferralInterest) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => REFERRAL_INTERESTS.indexOf(value));
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = `${id}-list`;

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function show() {
    setActive(Math.max(0, REFERRAL_INTERESTS.indexOf(value)));
    setOpen(true);
  }

  function choose(index: number) {
    const option = REFERRAL_INTERESTS[index];
    if (option) onChange(option);
    setOpen(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  }

  function onListKey(event: React.KeyboardEvent<HTMLUListElement>) {
    const last = REFERRAL_INTERESTS.length - 1;
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(last, i + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (event.key === "Home") { event.preventDefault(); setActive(0); }
    else if (event.key === "End") { event.preventDefault(); setActive(last); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(active); }
    else if (event.key === "Escape") {
      // Close only the list, not the whole popup.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      requestAnimationFrame(() => buttonRef.current?.focus());
    } else if (event.key === "Tab") setOpen(false);
  }

  return (
    <div className={`pgs-jt__select-row${open ? " is-open" : ""}`} ref={rootRef}>
      {/* The closed box keeps its place; the open list floats over the form so the popup never grows. */}
      <div className="pgs-jt__dropdown-slot">
        <div className="pgs-jt__dropdown">
          <button
            ref={buttonRef}
            id={id}
            type="button"
            className="pgs-jt__dropdown-button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-labelledby={`${labelId} ${id}`}
            onClick={show}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); show(); }
            }}
          >
            {value}
          </button>
        </div>
        {open && (
          <div className="pgs-jt__dropdown pgs-jt__dropdown--open">
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-labelledby={labelId}
              aria-activedescendant={`${id}-opt-${active}`}
              className="pgs-jt__options"
              onKeyDown={onListKey}
            >
              {REFERRAL_INTERESTS.map((option, index) => (
                <li
                  key={option}
                  id={`${id}-opt-${index}`}
                  role="option"
                  aria-selected={option === value}
                  className={`pgs-jt__option${index === active ? " is-active" : ""}`}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => choose(index)}
                >
                  {option}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <button
        type="button"
        className="pgs-jt__chev"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => (open ? setOpen(false) : show())}
      >
        <svg viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
