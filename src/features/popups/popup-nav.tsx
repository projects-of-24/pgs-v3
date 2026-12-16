import Link from "next/link";
import { POPUP_KEYS, POPUPS } from "./popup-list";
import type { PopupKey } from "./popup-open";
import { CALL_POPUP_NAMES, CALL_POPUPS, type QuickCallKey } from "./quick-call-text";
import { AUDIENCE_KEYS, AUDIENCES, type Audience } from "./popup-text";

function hrefOf(popup: PopupKey | QuickCallKey, audience: Audience): string {
  return audience === "anonymous" ? `/ops/popups/${popup}` : `/ops/popups/${popup}?audience=${audience}`;
}

/** /ops/popups: every website popup as a button; the open one is marked. Switching popup keeps the audience. */
export function PopupNav({ current, audience = "anonymous" }: { current?: PopupKey | QuickCallKey; audience?: Audience }) {
  return (
    <nav className="ops-popup-nav" aria-label="Website popups">
      {POPUP_KEYS.map((key) => (
        <Link key={key} href={hrefOf(key, audience)} aria-current={key === current ? "page" : undefined}>
          {POPUPS[key].name}
        </Link>
      ))}
      {CALL_POPUPS.map((key) => (
        <Link key={key} href={hrefOf(key, audience)} aria-current={key === current ? "page" : undefined}>{CALL_POPUP_NAMES[key]}</Link>
      ))}
    </nav>
  );
}

/** Who sees the words being edited: not logged in, Standard (logged in) or Premium. Each has its own words. */
export function PopupAudienceNav({ popup, current }: { popup: PopupKey | QuickCallKey; current: Audience }) {
  return (
    <nav className="ops-popup-audience" aria-label="Who sees these words">
      {AUDIENCE_KEYS.map((audience) => (
        <Link key={audience} href={hrefOf(popup, audience)} aria-current={audience === current ? "page" : undefined}>
          {AUDIENCES[audience].label}
        </Link>
      ))}
    </nav>
  );
}
