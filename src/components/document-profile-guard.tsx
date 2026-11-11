"use client";

/**
 * ZOOM-1 boundary guard (docs/ZOOM-REMOVAL-PLAN.md).
 *
 * The root layout chooses CSS (owned split vs Hostinger) and legacy scripts (main.js) on the
 * first full load only. A client navigation into a route with a different document profile
 * would keep the wrong CSS/JS ("jacket problem"). This guard:
 *   a) intercepts same-origin link clicks (capture phase, before legacy-page's router.push and
 *      next/link) and does a full page load when the target's profile differs;
 *   b) safety net for navigations that are not link clicks (router.push in code, back/forward):
 *      after the route changes, if its profile differs from the document's, reload once.
 * Navigations within the same profile are untouched (normal fast client navigation).
 */
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { documentProfileKey, needsFullDocumentLoad } from "@/lib/document-profile";

const RELOAD_GUARD_KEY = "pgs-doc-profile-reload";

function currentDocumentKey(): string | null {
  return document.documentElement.getAttribute("data-pgs-doc");
}

export function DocumentProfileGuard() {
  const pathname = usePathname();
  const initialPathname = useRef(pathname);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.hasAttribute("download")) return;
      if (link.target && link.target !== "_self") return;
      let url: URL;
      try {
        url = new URL(link.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;
      if (!needsFullDocumentLoad(currentDocumentKey(), url.pathname)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.location.assign(url.href);
    }
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (pathname === initialPathname.current) return;
    const docKey = currentDocumentKey();
    if (!docKey || documentProfileKey(pathname) === docKey) return;
    // One reload per path per tab session, so a server/client path mismatch can never loop.
    try {
      const marker = `${pathname}|${docKey}`;
      if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === marker) return;
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, marker);
    } catch {
      return; // storage blocked — fail safe: never risk a reload loop
    }
    window.location.reload();
  }, [pathname]);

  return null;
}
