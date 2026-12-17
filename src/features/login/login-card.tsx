"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CODE_LENGTH, postCode, type CodeAnswer, type LoginSurface } from "@/lib/login-code-rules";
import { CodeBoxes } from "./code-boxes";
import { EyeIcon, BoltIcon, GoogleIcon, LockIcon, MailIcon, ROLE_ICON } from "./login-icons";

/**
 * The form side of every sign-in screen (OAS look, approved canvas 17 Dec 2026), with the code step.
 *
 *   signin → code → (signed in)        signup → code → (signed in, /singup)
 *   forgot → code → new password → (signed in)
 *
 * Student and guardian: inside the popup (src/features/login/student-login-popup.tsx), modes switch in place.
 * Studio (Admin) and Workspace (Mentor): their own pages; Forgot Password? is its own page (forgotHref).
 */
export type LoginRole = "student" | "guardian" | "mentor" | "admin";
export type LoginMode = "signin" | "signup" | "forgot";
type Step = LoginMode | "code" | "new-password";

const SIGN_IN: Record<LoginRole, { title: string; sub: string; button: string; email: string }> = {
  student: { title: "Welcome", sub: "Access your #PGS account", button: "Access your #PGS account", email: "you@example.com" },
  guardian: { title: "Welcome", sub: "Follow your student's #PGS journey", button: "Access your #PGS account", email: "you@example.com" },
  mentor: { title: "Mentor Sign In", sub: "Sign in to your mentor workspace", button: "Access Mentor Workspace", email: "you@purpleguide.study" },
  admin: { title: "Staff Sign In", sub: "Sign in to the PGS admin panel", button: "Access Admin Panel", email: "you@purpleguide.study" }
};
const NO_SIGN_UP: Partial<Record<LoginRole, string>> = {
  mentor: "No sign-up here. Your admin creates your mentor account.",
  admin: "No sign-up here. Ask your Super Admin for an invite."
};

export function LoginCard({
  surface,
  role,
  initialMode = "signin",
  redirect,
  googleHref,
  forgotHref,
  signInHref,
  notice,
  onModeChange
}: {
  surface: LoginSurface;
  role: LoginRole;
  initialMode?: LoginMode;
  redirect?: string;
  /** Students: Continue with Google (no code: Google already proved the email). */
  googleHref?: string;
  /** Staff pages: Forgot Password? opens its own page. Without it the card switches in place. */
  forgotHref?: string;
  /** Staff forgot-password page: Back to sign in. */
  signInHref?: string;
  /** A message on the first screen (Google not available, link expired…). */
  notice?: string;
  onModeChange?: (mode: LoginMode) => void;
}) {
  const [step, setStep] = useState<Step>(initialMode);
  const [mode, setMode] = useState<LoginMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Remember me: unticked, the session ends when the browser closes (src/lib/login-session.ts).
  const [remember, setRemember] = useState(false);
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice ?? "");
  const [field, setField] = useState<CodeAnswer["field"]>();
  const [codeWrong, setCodeWrong] = useState(false);
  const [codeDead, setCodeDead] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // "Resend OTP in 24s"
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  // Screen readers and keyboards land on the new screen's title (the code screen: its first box).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (step !== "code") titleRef.current?.focus();
  }, [step]);

  const go = (next: Step) => {
    setError("");
    setField(undefined);
    setCodeWrong(false);
    if (next === "signin" || next === "signup" || next === "forgot") {
      setMode(next);
      onModeChange?.(next);
      setCode("");
      setCodeDead(false);
    }
    setStep(next);
  };
  const fail = (data: CodeAnswer) => {
    setError(data.message ?? "Something went wrong. Please try again.");
    setField(data.field);
  };
  const landed = (to: string) => window.location.assign(to);

  async function sendFirst(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setField(undefined);
    const { ok, data } = await postCode("start", { mode, surface, email, password: mode === "forgot" ? undefined : password, redirect });
    setBusy(false);
    if (!ok) return fail(data);
    setSentTo(data.email ?? email);
    setWait(data.resendIn ?? 60);
    setCode("");
    setCodeDead(false);
    go("code");
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== CODE_LENGTH) {
      setError(`Enter all ${CODE_LENGTH} digits.`);
      return;
    }
    setBusy(true);
    setError("");
    const { ok, data } = await postCode("verify", { code: digits, remember });
    if (ok && data.redirect) return landed(data.redirect);
    setBusy(false);
    if (ok && data.newPassword) {
      setPassword("");
      return go("new-password");
    }
    if (data.restart) {
      go(mode);
      return setError(data.message ?? "Please start again.");
    }
    setCodeWrong(Boolean(data.wrong));
    setCodeDead(Boolean(data.expired));
    fail(data);
  }

  async function resend() {
    if (busy || wait > 0) return;
    setBusy(true);
    setError("");
    const { ok, data } = await postCode("resend", {});
    setBusy(false);
    if (!ok) {
      if (data.restart) {
        go(mode);
        return setError(data.message ?? "Please start again.");
      }
      if (data.resendIn) setWait(data.resendIn);
      return fail(data);
    }
    setWait(data.resendIn ?? 60);
    setCode("");
    setCodeWrong(false);
    setCodeDead(false);
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const { ok, data } = await postCode("password", { password, remember });
    if (ok && data.redirect) return landed(data.redirect);
    setBusy(false);
    if (data.restart) {
      go("forgot");
      return setError(data.message ?? "Please start again.");
    }
    fail(data);
  }

  const words = SIGN_IN[role];
  const RoleIcon = ROLE_ICON[role];
  const student = role === "student" || role === "guardian";
  const switchTo = (next: LoginMode) => (forgotHref && next === "forgot" ? undefined : () => go(next));

  let heading: string;
  let sub: ReactNode;
  let phoneSub: string | null = null;
  let body: ReactNode;

  if (step === "code") {
    heading = "Enter OTP";
    sub = <>Enter the {CODE_LENGTH}-digit code we just sent to <strong>{sentTo}</strong>.</>;
    body = (
      <form className="pgs-login__form-step" onSubmit={verify} noValidate>
        <CodeBoxes value={code} onChange={(next) => { setCode(next); setCodeWrong(false); if (error) setError(""); }} invalid={codeWrong || codeDead} label="Verification code" />
        <Problem text={error} />
        <button type="submit" className="pgs-login__submit" disabled={busy || codeDead}>{busy ? "Checking…" : "Verify"}</button>
        <p className="pgs-login__note">
          Didn&apos;t get OTP?{" "}
          {wait > 0
            ? <span aria-live="polite">Resend OTP in {wait}s</span>
            : <button type="button" className="pgs-login__link pgs-login__link--strong" onClick={resend} disabled={busy}>Resend OTP</button>}
        </p>
        <p className="pgs-login__note"><button type="button" className="pgs-login__link" onClick={() => go(mode)}>Use a different email</button></p>
      </form>
    );
  } else if (step === "new-password") {
    heading = "Set a new password";
    sub = "Your code is right. Choose a new password to log in.";
    body = (
      <form onSubmit={savePassword} noValidate>
        <PasswordField value={password} onChange={setPassword} show={showPassword} onToggle={() => setShowPassword((value) => !value)} label="New password" placeholder="At least 8 characters" autoComplete="new-password" invalid={field === "password"} />
        <Problem text={error} />
        <button type="submit" className="pgs-login__submit" disabled={busy}>{busy ? "Saving…" : "Save & Log in"}</button>
      </form>
    );
  } else if (step === "forgot") {
    heading = "Forgot Password?";
    sub = "Enter your email. We'll send you a 6-digit code.";
    body = (
      <form onSubmit={sendFirst} noValidate>
        <EmailField value={email} onChange={setEmail} placeholder={words.email} invalid={field === "email"} />
        <Problem text={error} />
        <button type="submit" className="pgs-login__submit" disabled={busy}>{busy ? "Sending…" : "Send code"}</button>
        <p className="pgs-login__note">
          {signInHref
            ? <a className="pgs-login__link pgs-login__link--strong" href={signInHref}>Back to sign in</a>
            : <button type="button" className="pgs-login__link pgs-login__link--strong" onClick={() => go("signin")}>Back to log in</button>}
        </p>
      </form>
    );
  } else {
    const signUp = step === "signup";
    heading = signUp ? "Create your account" : words.title;
    sub = null; // OAS card: the heading alone (phones: a line under it, as the OAS phone card).
    phoneSub = signUp ? "Create your #PGS account in a minute" : words.sub;
    body = (
      <>
        {googleHref ? (
          <>
            <a className="pgs-login__google" href={googleHref}><GoogleIcon />Continue with Google</a>
            <p className="pgs-login__or">OR</p>
          </>
        ) : null}
        <form onSubmit={sendFirst} noValidate>
          <EmailField value={email} onChange={setEmail} placeholder={words.email} invalid={field === "email"} />
          <PasswordField value={password} onChange={setPassword} show={showPassword} onToggle={() => setShowPassword((value) => !value)} label="Password" placeholder={signUp ? "At least 8 characters" : "Your password"} autoComplete={signUp ? "new-password" : "current-password"} invalid={field === "password"} />
          {/* Phones (OAS): Remember me and Forgot Password? on one line; the button below, full width. */}
          <div className="pgs-login__remember-row">
            <label className="pgs-login__remember">
              <input type="checkbox" name="remember" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
              Remember me
            </label>
            {signUp ? null : forgotHref
              ? <a className="pgs-login__forgot pgs-login__phone" href={forgotHref}>Forgot Password?</a>
              : <button type="button" className="pgs-login__forgot pgs-login__phone" onClick={switchTo("forgot")}>Forgot Password?</button>}
          </div>
          <Problem text={error} />
          {/* OAS: the button with Forgot Password? beside it. */}
          <div className="pgs-login__actions">
            <button type="submit" className="pgs-login__submit" disabled={busy}>{busy ? "Sending code…" : signUp ? "Create your #PGS account" : words.button}</button>
            {signUp ? null : forgotHref
              ? <a className="pgs-login__forgot pgs-login__desk" href={forgotHref}>Forgot Password?</a>
              : <button type="button" className="pgs-login__forgot pgs-login__desk" onClick={switchTo("forgot")}>Forgot Password?</button>}
          </div>
          {student ? (
            <p className="pgs-login__switch">
              {signUp ? "Already have an account ? " : "Don't have an account ? "}
              <button type="button" className="pgs-login__switch-button" onClick={() => go(signUp ? "signin" : "signup")}>{signUp ? "Log in" : "Sign up"}</button>
            </p>
          ) : <p className="pgs-login__note">{NO_SIGN_UP[role]}</p>}
        </form>
      </>
    );
  }

  return (
    <div className="pgs-login__card" data-step={step}>
      <div className="pgs-login__head">
        <span className="pgs-login__icon pgs-login__phone" aria-hidden="true"><RoleIcon /></span>
        <h2 className="pgs-login__title" ref={titleRef} tabIndex={-1}>{heading}</h2>
        {sub ? <p className="pgs-login__sub">{sub}</p> : phoneSub ? <p className="pgs-login__sub pgs-login__phone">{phoneSub}</p> : null}
      </div>
      {body}
      <LoginTrust />
    </div>
  );
}

/** "Secure & Private · 98% Success Rate". Phones: a grey box, one line each (OAS). */
export function LoginTrust() {
  return (
    <p className="pgs-login__trust">
      <span><span className="pgs-login__phone"><LockIcon size={18} /></span>Secure &amp; Private</span><span><BoltIcon /><b>98%</b>&nbsp;Success Rate</span>
    </p>
  );
}

function Problem({ text }: { text: string }) {
  return <p className="pgs-login__error" role="alert" hidden={!text}>{text}</p>;
}

function EmailField({ value, onChange, placeholder, invalid }: { value: string; onChange: (value: string) => void; placeholder: string; invalid: boolean }) {
  return (
    <label className="pgs-login__field">
      <span className="pgs-login__label">Email address</span>
      <span className="pgs-login__input" data-invalid={invalid}>
        <span className="pgs-login__input-icon pgs-login__phone" aria-hidden="true"><MailIcon /></span>
        <input type="email" name="email" autoComplete="username" placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} required aria-invalid={invalid} />
      </span>
    </label>
  );
}

function PasswordField({ value, onChange, show, onToggle, label, placeholder, autoComplete, invalid }: {
  value: string; onChange: (value: string) => void; show: boolean; onToggle: () => void; label: string; placeholder: string; autoComplete: string; invalid: boolean;
}) {
  return (
    <label className="pgs-login__field">
      <span className="pgs-login__label">{label}</span>
      <span className="pgs-login__input" data-invalid={invalid}>
        <span className="pgs-login__input-icon pgs-login__phone" aria-hidden="true"><LockIcon /></span>
        <input type={show ? "text" : "password"} name="password" autoComplete={autoComplete} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} required aria-invalid={invalid} />
        <button type="button" className="pgs-login__eye" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={onToggle}><EyeIcon open={show} /></button>
      </span>
    </label>
  );
}
