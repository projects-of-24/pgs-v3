"use client";

/**
 * The Quick Call popup (approved design, 15 Dec 2026), in the PGS popup's look (pgs-popup.css).
 *   Anonymous: details → ready to book → Zoho Bookings calendar → booked
 *   Standard:  ready to book (details from the profile) → calendar → booked
 *   Premium:   "You're already in Premium. For any doubts, please contact your admin." (nothing is saved)
 * The words come from /api/popups/text/quick-call (Super Admin, /ops/popups/quick-call).
 * Scholarship Call ("Book Your Free Scholarship Call", 16 Dec 2026) is the same popup with its own words
 * (/ops/popups/scholarship-call); its requests are saved with lead source SCHOLARSHIP CALL.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { EMAIL_FIELD, NAME_FIELD, PHONE_FIELD, type PopupErrors, type PopupField } from "@/features/popups/popup-content";
import type { Audience } from "@/features/popups/popup-text";
import { QUICK_CALL, quickCallWords, type QuickCallKey } from "@/features/popups/quick-call-text";
import { QUICK_CALL_BOOKED_MESSAGE, validateQuickCall, type QuickCallStatus } from "./quick-call-fields";
import "@/features/popups/pgs-popup.css";
import "./quick-call.css";

const ART = "/assets/img/popups";
const PHONE = "(max-width: 600px)";
const FIELDS: readonly PopupField[] = [NAME_FIELD, EMAIL_FIELD, PHONE_FIELD];
const POLL_MS = 2_000;

export type QuickCallScreen = "form" | "ready" | "premium" | "calendar" | "booked";

/** What the words API answers for this visitor. */
export type QuickCallSetup = {
  /** Which call popup: Quick Call or Scholarship Call. */
  popup: QuickCallKey;
  audience: Audience;
  words: Record<string, string>;
  /** A logged-in student's details, shown on "ready to book". */
  account?: { name?: string; email?: string; phone?: string };
};

type Booked = Extract<QuickCallStatus, { booked: true }>;

export async function fetchQuickCallSetup(popup: QuickCallKey = QUICK_CALL): Promise<QuickCallSetup> {
  try {
    const response = await fetch(`/api/popups/text/${popup}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    const data = (await response.json()) as { audience?: Audience; text?: unknown; shown?: unknown; account?: QuickCallSetup["account"] };
    if (!response.ok || !data.audience) throw new Error("No words.");
    return { popup, audience: data.audience, words: quickCallWords(data.audience, data, popup), account: data.account };
  } catch {
    // The words did not arrive: the first words, and the form. The server still knows who the visitor is.
    return { popup, audience: "anonymous", words: quickCallWords("anonymous", null, popup) };
  }
}

function firstScreen(audience: Audience): QuickCallScreen {
  return audience === "premium" ? "premium" : audience === "standard" ? "ready" : "form";
}

function whenLabel(status: Booked): string {
  const zone = status.timezone || "Asia/Kolkata";
  const start = new Date(status.startTime);
  const minutes = status.endTime ? Math.round((new Date(status.endTime).getTime() - start.getTime()) / 60_000) : 15;
  try {
    const day = new Intl.DateTimeFormat("en-IN", { timeZone: zone, weekday: "short", day: "numeric", month: "short" }).format(start);
    const time = new Intl.DateTimeFormat("en-IN", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(start).toLowerCase();
    return `${day} · ${time}${zone === "Asia/Kolkata" ? " IST" : ""} · ${minutes} min`;
  } catch {
    return start.toLocaleString();
  }
}

/** Super Admin preview: one screen, never sends, never closes. */
export type QuickCallPreview = { screen: QuickCallScreen };

export function QuickCallPopup({ setup, openCount, preview }: { setup: QuickCallSetup; openCount: number; preview?: QuickCallPreview }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const { popup, audience, words, account } = setup;
  const [ownScreen, setScreen] = useState<QuickCallScreen>(() => firstScreen(audience));
  const screen = preview?.screen ?? ownScreen;
  const [values, setValues] = useState<Record<string, string>>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<PopupErrors>({});
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  /** call_leads.id and the Zoho page with it, once the request is saved. */
  const [booking, setBooking] = useState<{ ref: string; url: string } | null>(null);
  /** The booked call; its time arrives with Zoho's webhook (null until then). */
  const [booked, setBooked] = useState<Booked | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("zoom"));
    dialog.style.setProperty("--zoom", String(zoom > 0 ? zoom : 1));
    dialog.showModal();
    setOpen(true);
  }, [openCount]);

  const close = () => {
    if (!preview) dialogRef.current?.close();
  };

  /**
   * Every click can book a call (owner, 15 Dec 2026): after a booking, the next open starts the flow again with a
   * new request. A half-done request (calendar not booked yet) is kept, and typed details stay filled in.
   */
  function onClosed() {
    setOpen(false);
    setStatus("");
    if (ownScreen === "booked" || booked) {
      setBooked(null);
      setBooking(null);
      setScreen(firstScreen(audience));
    }
  }

  const checkBooked = useCallback(async (ref: string) => {
    try {
      const response = await fetch(`/api/quick-call/status?ref=${encodeURIComponent(ref)}`, { cache: "no-store" });
      const result = (await response.json()) as QuickCallStatus;
      if (response.ok && result.booked) {
        setBooked(result);
        // Off the calendar (and Zoho's "Book another appointment") at once.
        setScreen("booked");
        return true;
      }
    } catch {
      // Asked again on the next tick.
    }
    return false;
  }, []);

  // While the calendar is open: ask every 2 seconds whether Zoho's booking has arrived. When Zoho sends the
  // visitor to our thank-you page inside the frame, the calendar goes at once and the time follows.
  useEffect(() => {
    if (preview || !open || !booking || booked || (screen !== "calendar" && screen !== "booked")) return;
    let stopped = false;
    const timer = window.setInterval(() => { if (!stopped) void checkBooked(booking.ref); }, POLL_MS);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if ((event.data as { type?: string } | null)?.type !== QUICK_CALL_BOOKED_MESSAGE) return;
      setScreen("booked");
      // The webhook may land a moment after the redirect: keep asking quickly.
      void (async () => {
        for (let attempt = 0; attempt < 10 && !stopped; attempt += 1) {
          if (await checkBooked(booking.ref)) return;
          await new Promise((resolve) => window.setTimeout(resolve, 1000));
        }
      })();
    };
    window.addEventListener("message", onMessage);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("message", onMessage);
    };
  }, [preview, open, screen, booking, booked, checkBooked]);

  /** Saves the request (call_leads) and gets the booking page. Anonymous visitors send the form. */
  async function request(contact?: Record<string, string>): Promise<boolean> {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/quick-call", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...contact, popup, sourcePage: window.location.pathname, website: honeypotRef.current?.value ?? "" })
      });
      const result = (await response.json().catch(() => ({}))) as {
        ref?: string; bookingUrl?: string; message?: string; errors?: PopupErrors; premium?: boolean;
      };
      if (result.premium) {
        setScreen("premium");
        return false;
      }
      if (!response.ok || !result.ref || !result.bookingUrl) {
        if (result.errors) setErrors(result.errors);
        setStatus(result.message ?? "We could not save your details. Please try again.");
        return false;
      }
      setBooking({ ref: result.ref, url: result.bookingUrl });
      return true;
    } catch {
      setStatus("No connection. Check your internet and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || preview) return;
    const checked = validateQuickCall(values);
    if (!checked.ok) {
      setErrors(checked.errors);
      const first = FIELDS.find((field) => checked.errors[field.name]);
      if (first) document.getElementById(`${uid}-${first.name}`)?.focus();
      return;
    }
    if (await request(values)) setScreen("ready");
  }

  async function book() {
    if (busy || preview) return;
    if (booking || (await request())) setScreen("calendar");
  }

  const brand = (
    <div className="pgs-popup__brand">
      <div className="pgs-popup__head">
        {words.title ? <p className="pgs-popup__title" id={`${uid}-brand`}>{words.title}</p> : null}
        {words.tag ? <p className="pgs-popup__tag">{words.tag}</p> : null}
        {words.title ? <img className="pgs-popup__heart" src="/assets/img/heart.gif" alt="" /> : null}
      </div>
      {words.tagline ? <p className="pgs-popup__tagline"><FlowLines value={words.tagline} /></p> : null}
      {words.note ? (
        <div className="pgs-popup__note">
          <span className="pgs-popup__arrow" aria-hidden="true">
            <picture>
              <source media={PHONE} srcSet={`${ART}/arrow-small.svg`} />
              <img src={`${ART}/arrow-wide.svg`} alt="" />
            </picture>
          </span>
          <span><Lines value={words.note} /></span>
        </div>
      ) : null}
      <img className="pgs-popup__art" src={`${ART}/bump.webp`} alt="" />
    </div>
  );

  const statusLine = <p className="pgs-popup__status" role="status" aria-live="polite">{status}</p>;
  const who = account && (account.name || account.email)
    ? [account.name, account.email, account.phone].filter(Boolean).join(" · ")
    : values.name ? [values.name, values.email].filter(Boolean).join(" · ") : "";

  let body;
  if (screen === "form") {
    body = (
      <div className="pgs-popup__card">
        {brand}
        <form className="pgs-popup__form" noValidate onSubmit={submit}>
          {FIELDS.map((field) => (
            <div className={`pgs-popup__field${errors[field.name] ? " is-invalid" : ""}`} key={field.name}>
              <label htmlFor={`${uid}-${field.name}`}>
                {field.label}
                <span className="pgs-popup__req" aria-hidden="true"> *</span>
              </label>
              <span className="pgs-popup__input">
                <input
                  id={`${uid}-${field.name}`}
                  name={field.name}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  maxLength={field.maxLength}
                  value={values[field.name] ?? ""}
                  aria-required="true"
                  aria-invalid={Boolean(errors[field.name])}
                  aria-describedby={[field.hint && `${uid}-${field.name}-hint`, errors[field.name] && `${uid}-${field.name}-error`].filter(Boolean).join(" ") || undefined}
                  onChange={(event) => {
                    const value = field.clean(event.target.value);
                    setValues((current) => ({ ...current, [field.name]: value }));
                    if (errors[field.name]) setErrors((current) => ({ ...current, [field.name]: undefined }));
                  }}
                />
                {field.hint ? (
                  <span className="pgs-popup__hint" id={`${uid}-${field.name}-hint`} hidden={Boolean(values[field.name])}>
                    {field.hint.map((part) => <span key={part}>{part} </span>)}
                  </span>
                ) : null}
              </span>
              {errors[field.name] ? <span className="pgs-popup__error" id={`${uid}-${field.name}-error`}>{errors[field.name]}</span> : null}
            </div>
          ))}
          <input ref={honeypotRef} className="pgs-popup__hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
          <button type="submit" className="pgs-popup__cta" disabled={busy}>
            {busy ? "saving…" : words.cta}
            <picture>
              <source media={PHONE} srcSet={`${ART}/return-small.svg`} />
              <img src={`${ART}/return-wide.svg`} alt="" />
            </picture>
          </button>
          {words.form_line ? <p className="qc-fine">{words.form_line}</p> : null}
          {statusLine}
        </form>
        <CloseButton onClick={close} lightOnPhone />
      </div>
    );
  } else if (screen === "premium") {
    body = (
      <div className="pgs-popup__card">
        {brand}
        <div className="qc-panel">
          {words.premium_chip ? <span className="qc-chip">{words.premium_chip}</span> : null}
          <h2 className="qc-title" id={`${uid}-title`}>{words.premium_title}</h2>
          {words.premium_text ? <p className="qc-text">{words.premium_text}</p> : null}
          <button type="button" className="qc-button" onClick={close}>{words.premium_cta}</button>
        </div>
        <CloseButton onClick={close} lightOnPhone />
      </div>
    );
  } else if (screen === "ready") {
    body = (
      <div className="pgs-popup__card qc-card">
        <div className="qc-panel">
          {words.ready_chip ? <span className="qc-chip">{words.ready_chip}</span> : null}
          <h2 className="qc-title" id={`${uid}-title`}>{words.ready_title}</h2>
          {words.ready_text ? <p className="qc-text">{words.ready_text}</p> : null}
          {who ? <p className="qc-who">{who}</p> : preview ? <p className="qc-who">Asha Rao · asha@example.com</p> : null}
          <button type="button" className="qc-button" disabled={busy} onClick={() => void book()}>
            {busy ? "one moment…" : words.ready_cta}
          </button>
          {words.ready_later ? <p className="qc-later">{words.ready_later}</p> : null}
          {statusLine}
        </div>
        <CloseButton onClick={close} />
      </div>
    );
  } else if (screen === "calendar") {
    body = (
      <div className="pgs-popup__card qc-card qc-card--calendar">
        <h2 className="pgs-popup__sr" id={`${uid}-title`}>Pick a time for your call</h2>
        <div className="qc-frame">
          {booking && !preview ? (
            <iframe ref={frameRef} src={booking.url} title="Pick a time for your call (Zoho Bookings)" loading="eager" referrerPolicy="strict-origin-when-cross-origin" />
          ) : (
            <p className="qc-frame__placeholder">The Zoho Bookings calendar shows here. Its slots and words are changed in Zoho Bookings.</p>
          )}
        </div>
        {words.slots_line ? <p className="qc-slots">{words.slots_line}</p> : null}
        <CloseButton onClick={close} />
      </div>
    );
  } else {
    body = (
      <div className="pgs-popup__card qc-card">
        <div className="qc-panel">
          {words.booked_chip ? <span className="qc-chip">{words.booked_chip}</span> : null}
          <h2 className="qc-title" id={`${uid}-title`}>{words.booked_title}</h2>
          {booked ? <p className="qc-when">{whenLabel(booked)}</p> : preview ? <p className="qc-when">Thu 17 Dec · 11:30 am IST · 15 min</p> : null}
          {words.booked_text ? <p className="qc-text">{words.booked_text}</p> : null}
          {words.booked_small ? <p className="qc-later">{words.booked_small}</p> : null}
        </div>
        <CloseButton onClick={close} />
      </div>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="pgs-popup qc"
      data-popup={popup}
      data-screen={screen}
      aria-labelledby={screen === "form" && words.title ? `${uid}-brand` : `${uid}-title`}
      onClose={onClosed}
      onCancel={(event) => {
        if (preview) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
    >
      {body}
    </dialog>
  );
}

function Lines({ value }: { value: string }) {
  return value.split("\n").filter(Boolean).map((line) => <span className="pgs-popup__line" key={line}>{line} </span>);
}

/** Desktop rows; one paragraph on phones (like the other popups). */
function FlowLines({ value }: { value: string }) {
  const rows = value.split("\n").filter(Boolean);
  if (rows.length < 2) return <Lines value={value} />;
  return (
    <>
      <span className="pgs-popup__on-wide"><Lines value={value} /></span>
      <span className="pgs-popup__on-phone"><span className="pgs-popup__line">{rows.join(" ")}</span></span>
    </>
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
