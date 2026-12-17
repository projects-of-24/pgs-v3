"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { CODE_LENGTH, postCode, type CodeAnswer, type LoginSurface } from "@/lib/login-code-rules";
import { CodeBoxes } from "./code-boxes";
import { LoginTrust, type LoginRole } from "./login-card";
import { loginFontClass } from "./login-fonts";
import { CloseIcon, EyeIcon, LockIcon } from "./login-icons";
import { LoginPhoneBar, LoginSide } from "./login-side";
import "./login.css";

/**
 * Change password from My profile (approved canvas: ChangePassword → ResetByEmail → PasswordUpdated, 17 Dec 2026).
 *
 *   old + new twice → code emailed → code → changed
 *   "Forgot it? Reset by email instead" → code emailed → code + new twice → changed
 *
 * Same code routes as sign in / sign up (/api/auth/code/{start,resend,verify}, mode "change"). The server checks
 * the old password, the 10-character rule and that both new passwords match; after the right code it signs out
 * every other device and keeps this one signed in (src/lib/login-code-server.ts).
 */
type Step = "password" | "code" | "email" | "done";
const MIN = 10;
/** Where "Password updated!" leads: staff to their own dashboard, everyone else to the home page. */
const DONE_LINK: Partial<Record<LoginRole, { href: string; label: string }>> & { student: { href: string; label: string } } = {
  admin: { href: "/admin", label: "Back to dashboard" },
  mentor: { href: "/workspace", label: "Back to dashboard" },
  student: { href: "/", label: "Back to home" }
};

export function ChangePasswordButton({
  surface,
  role,
  className,
  label = "Change password"
}: {
  surface: LoginSurface;
  role: LoginRole;
  className?: string;
  label?: string;
}) {
  // ?changePassword=1 opens it: the account menus, /change_password and /studio/change-password link here.
  const asked = useSearchParams().get("changePassword") === "1";
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  // Opened after paint (the dialog lives in <body>, a portal, which the server cannot render), and again each time
  // the flag comes back: the menu link used on this same page.
  useEffect(() => {
    if (!asked) return;
    const frame = window.requestAnimationFrame(() => { setKey((value) => value + 1); setOpen(true); });
    return () => window.cancelAnimationFrame(frame);
  }, [asked]);
  const close = () => {
    setOpen(false);
    // A reload must not open it again; the menu link opens it again because the flag comes back.
    const url = new URL(window.location.href);
    if (url.searchParams.has("changePassword")) {
      url.searchParams.delete("changePassword");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  };
  return (
    <>
      <button type="button" className={className} onClick={() => { setKey((value) => value + 1); setOpen(true); }}>{label}</button>
      {/* In <body>: the profile pages put this button inside their own <form>, and forms cannot nest. */}
      {open ? createPortal(<ChangePasswordDialog key={key} surface={surface} role={role} onClose={close} />, document.body) : null}
    </>
  );
}

export function ChangePasswordDialog({ surface, role, onClose }: { surface: LoginSurface; role: LoginRole; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>("password");
  // Where the code screen goes back to, and whether the new password comes with the code.
  const [byEmail, setByEmail] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState({ old: false, password: false, again: false });
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [field, setField] = useState<CodeAnswer["field"]>();
  const [codeWrong, setCodeWrong] = useState(false);
  const [codeDead, setCodeDead] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (step !== "code" && step !== "email") titleRef.current?.focus();
  }, [step]);

  const go = (next: Step) => {
    setError("");
    setField(undefined);
    setCodeWrong(false);
    setStep(next);
  };
  const fail = (data: CodeAnswer) => {
    setError(data.message ?? "Something went wrong. Please try again.");
    setField(data.field);
  };
  /** The code is gone (used, expired): back to step 1. Signed out (401): reload, the page asks to log in. */
  const restart = (data: CodeAnswer, status: number) => {
    if (status === 401) return window.location.reload();
    setCode("");
    setCodeDead(false);
    go("password");
    setByEmail(false);
    setError(data.message ?? "Please start again.");
  };
  /** Checked here first so a typo costs no email; the server checks again. */
  const newPasswordProblem = (): CodeAnswer | null => {
    if (password.length < MIN) return { message: `Use at least ${MIN} characters.`, field: "password" };
    if (password !== again) return { message: "The two new passwords do not match.", field: "cpassword" };
    return null;
  };

  async function start(how: "password" | "email") {
    if (busy) return;
    setBusy(true);
    setError("");
    setField(undefined);
    const body = how === "email"
      ? { mode: "change", how: "email", surface }
      : { mode: "change", surface, old_password: oldPassword, password, cpassword: again };
    const { ok, status, data } = await postCode("start", body);
    setBusy(false);
    if (!ok) {
      if (data.restart && status === 401) return window.location.reload();
      return fail(data);
    }
    setSentTo(data.email ?? "");
    setWait(data.resendIn ?? 60);
    setCode("");
    setCodeDead(false);
    setByEmail(how === "email");
    if (how === "email") { setPassword(""); setAgain(""); }
    go(how === "email" ? "email" : "code");
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (!oldPassword) return fail({ message: "Enter your old password.", field: "old_password" });
    const problem = newPasswordProblem();
    if (problem) return fail(problem);
    // Said here, so it does not use up one of the 6 tries in 15 minutes (the server checks again).
    if (password === oldPassword) return fail({ message: "Choose a new password that is different from the old one.", field: "password" });
    await start("password");
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== CODE_LENGTH) return fail({ message: `Enter all ${CODE_LENGTH} digits.` });
    if (byEmail) {
      const problem = newPasswordProblem();
      if (problem) return fail(problem);
    }
    setBusy(true);
    setError("");
    setField(undefined);
    const { ok, status, data } = await postCode("verify", { code: digits, password, cpassword: again });
    setBusy(false);
    if (ok && data.changed) {
      setOldPassword(""); setPassword(""); setAgain(""); setCode("");
      return go("done");
    }
    if (data.restart) return restart(data, status);
    setCodeWrong(Boolean(data.wrong));
    setCodeDead(Boolean(data.expired));
    fail(data);
  }

  async function resend() {
    if (busy || wait > 0) return;
    setBusy(true);
    setError("");
    const { ok, status, data } = await postCode("resend", {});
    setBusy(false);
    if (!ok) {
      if (data.restart) return restart(data, status);
      if (data.resendIn) setWait(data.resendIn);
      return fail(data);
    }
    setWait(data.resendIn ?? 60);
    setCode("");
    setCodeWrong(false);
    setCodeDead(false);
  }

  const toggle = (name: keyof typeof show) => () => setShow((value) => ({ ...value, [name]: !value[name] }));
  const onCode = (next: string) => { setCode(next); setCodeWrong(false); if (error) setError(""); };
  const resendLine = (
    <p className="pgs-login__note">
      No code?{" "}
      {wait > 0
        ? <span aria-live="polite">Resend in {wait}s</span>
        : <button type="button" className="pgs-login__link pgs-login__link--strong" onClick={resend} disabled={busy}>Resend code</button>}
    </p>
  );
  const newFields = (
    <>
      <Field label="New password" value={password} onChange={setPassword} show={show.password} onToggle={toggle("password")} autoComplete="new-password" invalid={field === "password"} hint={`At least ${MIN} characters.`} />
      <Field label="Confirm new password" value={again} onChange={setAgain} show={show.again} onToggle={toggle("again")} autoComplete="new-password" invalid={field === "cpassword"} />
    </>
  );

  let heading: string;
  let sub: ReactNode;
  let body: ReactNode;
  if (step === "done") {
    heading = "Password updated!";
    sub = "Any other device that was signed in has been signed out. You stay signed in here.";
    const back = DONE_LINK[role] ?? DONE_LINK.student;
    body = <a className="pgs-login__submit pgs-change__wide" href={back.href}>{back.label}</a>;
  } else if (step === "email") {
    heading = "Reset password";
    sub = <>We&apos;ve sent a {CODE_LENGTH}-digit code to your email, <strong>{sentTo}</strong>. It works for 10 minutes.</>;
    body = (
      <form className="pgs-login__form-step" onSubmit={verify} noValidate>
        <CodeBoxes value={code} onChange={onCode} invalid={codeWrong || codeDead} label="Verification code" />
        {newFields}
        <Problem text={error} />
        <button type="submit" className="pgs-login__submit" disabled={busy || codeDead}>{busy ? "Changing…" : "Change password"}</button>
        {resendLine}
        <p className="pgs-login__note"><button type="button" className="pgs-login__link" onClick={() => { setByEmail(false); go("password"); }}>← Back to change password</button></p>
      </form>
    );
  } else if (step === "code") {
    heading = "Enter OTP";
    sub = <>Enter the {CODE_LENGTH}-digit code we just sent to <strong>{sentTo}</strong>. It works for 10 minutes.</>;
    body = (
      <form className="pgs-login__form-step" onSubmit={verify} noValidate>
        <CodeBoxes value={code} onChange={onCode} invalid={codeWrong || codeDead} label="Verification code" />
        <Problem text={error} />
        <button type="submit" className="pgs-login__submit" disabled={busy || codeDead}>{busy ? "Checking…" : "Verify & Save"}</button>
        {resendLine}
        <p className="pgs-login__note"><button type="button" className="pgs-login__link" onClick={() => go("password")}>← Back to change password</button></p>
      </form>
    );
  } else {
    heading = "Change password";
    sub = "Enter your current password, then the new one twice. We'll email you a code to confirm.";
    body = (
      <form className="pgs-login__form-step" onSubmit={savePassword} noValidate>
        <Field label="Old password" value={oldPassword} onChange={setOldPassword} show={show.old} onToggle={toggle("old")} autoComplete="current-password" invalid={field === "old_password"} />
        {newFields}
        <Problem text={error} />
        <button type="submit" className="pgs-login__submit" disabled={busy}>{busy ? "Sending code…" : "Save New Password"}</button>
        <p className="pgs-login__note"><button type="button" className="pgs-login__link pgs-login__link--strong" onClick={() => start("email")} disabled={busy}>Forgot it? Reset by email instead</button></p>
      </form>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className={`pgs-login-dialog ${loginFontClass}`}
      aria-label={heading}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      // React passes events up through the portal: the profile form around the button must not see these.
      onSubmit={(event) => event.stopPropagation()}
    >
      <div className="pgs-login" style={{ position: "relative" }}>
        <button type="button" className="pgs-login__close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        <LoginPhoneBar role={role} />
        <LoginSide role={role} />
        <div className="pgs-login__main">
          <div className="pgs-login__card" data-step={step}>
            <div className="pgs-login__head">
              <span className="pgs-login__icon pgs-login__phone" aria-hidden="true"><LockIcon size={28} /></span>
              <h2 className="pgs-login__title" ref={titleRef} tabIndex={-1}>{heading}</h2>
              <p className="pgs-login__sub">{sub}</p>
            </div>
            {body}
            {step === "done" ? null : (
              <p className="pgs-change__dots" aria-label={step === "password" ? "Step 1 of 2" : "Step 2 of 2"}>
                <span data-on={step === "password"} /><span data-on={step !== "password"} />
              </p>
            )}
            <LoginTrust />
          </div>
        </div>
      </div>
    </dialog>
  );
}

function Problem({ text }: { text: string }) {
  return <p className="pgs-login__error" role="alert" hidden={!text}>{text}</p>;
}

function Field({ label, value, onChange, show, onToggle, autoComplete, invalid, hint }: {
  label: string; value: string; onChange: (value: string) => void; show: boolean; onToggle: () => void; autoComplete: string; invalid: boolean; hint?: string;
}) {
  return (
    <label className="pgs-login__field">
      <span className="pgs-login__label">{label}</span>
      <span className="pgs-login__input" data-invalid={invalid}>
        <span className="pgs-login__input-icon pgs-login__phone" aria-hidden="true"><LockIcon /></span>
        <input type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(event) => onChange(event.target.value)} required aria-invalid={invalid} />
        <button type="button" className="pgs-login__eye" aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={show} onClick={onToggle}><EyeIcon open={show} /></button>
      </span>
      {hint ? <span className="pgs-change__hint">{hint}</span> : null}
    </label>
  );
}
