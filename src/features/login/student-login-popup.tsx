"use client";

import { useEffect, useRef, useState } from "react";
import { LoginCard, type LoginMode } from "./login-card";
import { loginFontClass } from "./login-fonts";
import { CloseIcon } from "./login-icons";
import { LoginPhoneBar, LoginSide } from "./login-side";
import "./login.css";

export const LOGIN_OPEN_EVENT = "pgs:login-open";
/** closeTo: closing goes there (/login itself has no page under the popup). notice: a message on the first screen. */
export type LoginOpenRequest = { mode?: LoginMode; redirect?: string; closeTo?: string; notice?: string };

/** Open the student log in / sign up popup from any script: openStudentLogin({ mode: "signup" }). */
export function openStudentLogin(request: LoginOpenRequest = {}) {
  window.dispatchEvent(new CustomEvent<LoginOpenRequest>(LOGIN_OPEN_EVENT, { detail: request }));
}

/** Legacy links carry ?redirect=purplepremiumhome%3F… without the leading slash; the server cleans it again. */
function redirectOf(url: URL): string {
  const asked = url.searchParams.get("redirect");
  if (asked) return asked;
  const here = `${window.location.pathname}${window.location.search}`;
  return /^\/(login|singup)\b/i.test(window.location.pathname) ? "/student/dashboard" : here;
}

function isStudentLoginLink(url: URL): boolean {
  return url.origin === window.location.origin && url.pathname.toLowerCase() === "/login" && !url.searchParams.has("surface");
}

/**
 * Mounted once in the root layout. Every "Login" link to /login (header, sidebar, "Login Required", the
 * premium gates) opens the popup in place of the old page (owner, 17 Dec 2026). /login itself opens it over
 * the home page (src/app/login/page.tsx, OpenStudentLogin).
 */
export function StudentLoginHost() {
  const [request, setRequest] = useState<(LoginOpenRequest & { key: number }) | null>(null);

  useEffect(() => {
    let count = 0;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self")) return;
      let url: URL;
      try { url = new URL(link.href, window.location.href); } catch { return; }
      if (!isStudentLoginLink(url)) return;
      event.preventDefault();
      event.stopPropagation();
      const signup = url.searchParams.get("signup") === "1" || url.searchParams.get("mode") === "signup";
      setRequest({ mode: signup ? "signup" : "signin", redirect: redirectOf(url), key: ++count });
    };
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<LoginOpenRequest>).detail ?? {};
      setRequest({ ...detail, mode: detail.mode ?? "signin", redirect: detail.redirect ?? redirectOf(new URL(window.location.href)), key: ++count });
    };
    document.addEventListener("click", onClick, { capture: true });
    window.addEventListener(LOGIN_OPEN_EVENT, onOpen);
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener(LOGIN_OPEN_EVENT, onOpen);
    };
  }, []);

  if (!request) return null;
  return (
    <StudentLoginPopup
      key={request.key}
      mode={request.mode ?? "signin"}
      redirect={request.redirect}
      notice={request.notice}
      onClose={() => {
        setRequest(null);
        if (request.closeTo) window.location.replace(request.closeTo);
      }}
    />
  );
}

/** /login: opens the popup once the page is up (the host in the root layout listens). */
export function OpenStudentLogin(request: LoginOpenRequest) {
  const asked = useRef(request);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => openStudentLogin(asked.current));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return null;
}

function StudentLoginPopup({ mode, redirect, notice, onClose }: { mode: LoginMode; redirect?: string; notice?: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState<LoginMode>(mode);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const googleHref = `/auth/google?next=${encodeURIComponent(redirect ?? "/student/dashboard")}`;
  return (
    <dialog
      ref={dialogRef}
      className={`pgs-login-dialog ${loginFontClass}`}
      aria-label={current === "signup" ? "Create #PGS Account" : current === "forgot" ? "Forgot password" : "Log in to #PGS"}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="pgs-login" style={{ position: "relative" }}>
        <button type="button" className="pgs-login__close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        <LoginPhoneBar role="student" />
        <LoginSide role="student" />
        <div className="pgs-login__main">
          <LoginCard surface="student" role="student" initialMode={mode} redirect={redirect} notice={notice} googleHref={googleHref} onModeChange={setCurrent} />
        </div>
      </div>
    </dialog>
  );
}
