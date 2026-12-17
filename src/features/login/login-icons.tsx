/** The sign-in screens' line icons (the canvas's own strokes). Decorative: aria-hidden. */
import type { ReactElement } from "react";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function MailIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M4 6h16v12H4z" /><path d="m4 7 8 6 8-6" /></svg>;
}
export function LockIcon({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...line}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
}
export function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" {...line}>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
      {open ? <path d="M4 4l16 16" /> : null}
    </svg>
  );
}
export function BoltIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>;
}
export function CloseIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" {...line} strokeWidth={2}><path d="M6 6l12 12M18 6 6 18" /></svg>;
}
export function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.4 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

function Cap() {
  return <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="m2 9 10-5 10 5-10 5z" /><path d="M6 11v5c3 2 9 2 12 0v-5" /></svg>;
}
function People() {
  return <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" {...line}><circle cx="9" cy="8" r="3.5" /><path d="M2 20c1-3.5 3.5-5 7-5s6 1.5 7 5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .7 3.3 2.3 4 5" /></svg>;
}
function Shield() {
  return <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></svg>;
}
function Home() {
  return <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></svg>;
}

/** The icon above each card's title. */
export const ROLE_ICON: Record<"student" | "guardian" | "mentor" | "admin", () => ReactElement> = {
  student: Cap,
  guardian: Home,
  mentor: People,
  admin: Shield
};

/** The purple side's perk icons, by name. */
export const PERK_ICON: Record<string, () => ReactElement> = {
  star: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></svg>,
  cap: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="m2 9 10-5 10 5-10 5z" /><path d="M6 11v5c3 2 9 2 12 0v-5" /></svg>,
  chart: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  phone: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z" /></svg>,
  people: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><circle cx="9" cy="8" r="3.5" /><path d="M2 20c1-3.5 3.5-5 7-5s6 1.5 7 5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .7 3.3 2.3 4 5" /></svg>,
  calendar: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  doc: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></svg>,
  inbox: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><path d="M3 13h5l1.5 3h5L16 13h5" /><path d="M5 5h14l2 8v6H3v-6z" /></svg>,
  grid: () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" {...line}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11" /></svg>
};
