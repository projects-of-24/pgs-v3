/**
 * Document profile — which stylesheets + legacy scripts the root layout puts in <head>/<body>
 * for a route. ZOOM-1 (2026-11-11, docs/ZOOM-REMOVAL-PLAN.md).
 *
 * The root layout picks these on the FIRST full page load only; Next.js never re-renders the
 * root layout on client navigation. So a client navigation between two routes with different
 * profiles keeps the wrong CSS/JS. `DocumentProfileGuard` uses `documentProfileKey()` to force a
 * full page load whenever a navigation crosses profiles.
 *
 * Shared by server (src/app/layout.tsx) and client (document-profile-guard.tsx) — keep it pure.
 */

/**
 * OWN-LINK: routes on the owned split (1:1 copy of Hostinger style.css +
 * responsive.css, decisions 27/32). Every route not listed stays on Hostinger.
 * Add a route here only inside that route's H-R gate.
 *   /preview/header  — chrome lab (OWN-LINK-H)
 *   /preview/about   — About H-R pass 2
 *   /about           — About LIVE cutover (2026-09-27, owner QC passed + locked)
 *   /preview/finance — Finance H-R pass 2
 *   /finance         — Finance LIVE cutover (2026-09-30)
 *   /preview/error-404 — Error 404 H-R pass 2 (live /error_404 + unknown-URL 404 join at step 4)
 *   /error_404       — Error 404 LIVE cutover (2026-10-01); unknown URLs use src/app/global-not-found.tsx
 *   /purpleusmle     — USMLE lab-2 LIVE cutover (2026-10-03 Gate 1)
 *   /preview/purpleplab-2 — PLAB lab-2 preview QC (2026-10-03 Gate 2a)
 *   /purpleplab      — PLAB lab-2 LIVE cutover (2026-10-03 Gate 2b)
 *   /preview/purpleamc-2 — AMC lab-2 preview QC (2026-10-03 Gate 3a)
 *   /purpleamc       — AMC lab-2 LIVE cutover (2026-10-03 Gate 3b)
 *   /preview/purplenonmedical-2 — non-medical lab-2 chrome + OWNED_SPLIT (2026-10-03 N-G0)
 *   /preview/purplemedical* — medical iPad labs (Paper / Figma / ipad)
 *   /preview/student-feed-ipad-* — feed iPad A/B labs (Figma / Paper)
 *   /preview/explorecountries — Explore H-R pass 2 (2026-10-10 HR-explore-2)
 *   /explorecountries — Explore LIVE chrome cutover (2026-10-10)
 *   /preview/countries — Country destination LOCKED narrow (Figma 26:2456 · 2026-10-10)
 *   /preview/countries-2 — Country destination wide rails (Figma 27:2999 · 2026-10-10)
 *   /preview/cvreadyprogram — CV Ready H-R pass 2 OWNED_SPLIT (2026-10-11)
 */
export const OWNED_SPLIT_ROUTES: ReadonlySet<string> = new Set([
  "/preview/header",
  "/preview/about",
  "/about",
  "/preview/finance",
  "/finance",
  "/preview/error-404",
  "/error_404",
  "/preview/scholarship",
  "/scholarship",
  "/preview/purpleusmle",
  "/preview/purpleusmle-2",
  /* USMLE lab-2 LIVE cutover (2026-10-03) — same tree as /preview/purpleusmle-2 */
  "/purpleusmle",
  /* PLAB lab-2 preview QC (2026-10-03 Gate 2a) */
  "/preview/purpleplab-2",
  /* PLAB lab-2 LIVE cutover (2026-10-03 Gate 2b) */
  "/purpleplab",
  /* AMC lab-2 preview QC (2026-10-03 Gate 3a) */
  "/preview/purpleamc-2",
  /* AMC lab-2 LIVE cutover (2026-10-03 Gate 3b) */
  "/purpleamc",
  /* Non-medical lab-2 chrome + OWNED_SPLIT (2026-10-03 N-G0) — body iPad later */
  "/preview/purplenonmedical-2",
  /* Purple Medical iPad labs — React chrome + owned split */
  "/preview/purplemedical",
  "/preview/purplemedical-figma",
  "/preview/purplemedical-paper",
  /* Student feed iPad A/B labs — React chrome + owned split */
  "/preview/student-feed-ipad-figma",
  "/preview/student-feed-ipad-paper",
  /* Premium Home H-R lab (2026-12-02 HR-premiumhome-2) — React chrome + owned split */
  "/preview/purplepremiumhome",
  /* USMLE Rotation H-R lab (2026-12-03 HR-usmlerotation-2) — React chrome + owned split */
  "/preview/usmlerotation-body",
  /* Uni Tie-up H-R lab (2026-12-03 HR-unitieup-2) — React chrome + owned split */
  "/preview/unitieup",
  /* Student feed H-R labs (2026-12-03 HR-feed-2) — React chrome + owned split */
  "/preview/student-feed",
  "/preview/student-feed-anonymous",
  "/preview/student-feed-premium",
  /* Track Progress H-R labs (2026-12-03 HR-ftp-2) — React chrome + owned split */
  "/preview/feed-track-progress",
  "/preview/feed-track-progress-premium",
  /* Upload Your Docs H-R labs (2026-12-03 HR-uyd-2) — React chrome + owned split */
  "/preview/upload-your-docs",
  "/preview/upload-your-docs-premium",
  /* Purple Events H-R labs (2026-12-03 HR-events-2) — React chrome + owned split */
  "/preview/purpleevents-lite",
  "/preview/purpleevents-face",
  /* Courses H-R lab (2026-12-03 HR-courses-2) — React chrome + owned split */
  "/preview/programs-courses",
  /* LIVE-8 (2026-12-03, owner GO "do above to main"): React chrome live cutover */
  "/purplepremiumhome",
  "/purplenonmedical",
  "/usmlerotation",
  "/cvreadyprogram",
  "/unitieup",
  "/student/dashboard",
  "/feed_track_progress",
  "/upload_your_doc",
  /* Explore Countries H-R pass 2 + LIVE chrome cutover (2026-10-10) */
  "/preview/explorecountries",
  "/explorecountries",
  /* Country destination — LOCKED narrow + wide clamp lab (2026-10-10) */
  "/preview/countries",
  "/preview/countries-2",
  /* Country destination LIVE cutover (2026-10-10) — same template as /preview/countries-2 */
  "/countriesusa",
  "/countriesuk",
  "/countriesaus",
  "/countriescanada",
  "/countrieseurope",
  "/countriesfrance",
  "/countriesgermany",
  "/countriesmauritius",
  "/countriesnz",
  "/countriesothers",
  /* CV Ready H-R pass 2 (2026-10-11) — preview only; live joins at HR-cvready-3 */
  "/preview/cvreadyprogram",
  /* LB-LAB (2026-12-26, owner "make live … with a preview"): Loopboard lab — owned CSS only, no Hostinger */
  "/preview/loopboard",
  /* LB-4 (2026-12-27): Loopboard on the real database — same owned CSS as the lab */
  "/preview/loopboard-live"
]);

/**
 * ZOOM-2: owned-split routes that render WITHOUT the legacy html{zoom:0.9}
 * (<html data-pgs-zoom-free> + src/features/owned-css/split/pgs-owned-50-zoom-free.css).
 * Only effective for routes that are also in OWNED_SPLIT_ROUTES — Hostinger style.css keeps its zoom.
 * Add a route only inside its ZOOM gate (docs/ZOOM-REMOVAL-PLAN.md), after its ×0.9 bake passes the harness.
 */
export const ZOOM_FREE_ROUTES: ReadonlySet<string> = new Set<string>([
  /* ZOOM-3 pilot (2026-11-11): chrome lab — blocks wrapped at 0.9, look unchanged */
  "/preview/header",
  /* ZOOM-4 pilot (2026-11-11): 404 body baked ×0.9 (approach A), type real (D1) */
  "/preview/error-404",
  /* ZOOM-5 (2026-12-02): About body baked ×0.9 (approach A), type real (D1), sub-floor type kept as written (Q1 a) */
  "/preview/about",
  /* ZOOM-6 (2026-12-02): Explore countries body baked ×0.9 (approach A) */
  "/preview/explorecountries",
  /* ZOOM-6 LIVE (2026-12-02, owner "make this page live"): first live zoom-free route — same baked body as the lab */
  "/explorecountries",
  /* ZOOM-7 (2026-12-02): Finance lab body baked ×0.9 (approach A) — live /finance stays zoomed until owner QC */
  "/preview/finance",
  /* ZOOM-8 (2026-12-02): Scholarship lab body baked ×0.9 (approach A) — live /scholarship stays zoomed until owner QC */
  "/preview/scholarship",
  /* ZOOM-9 (2026-12-02): USMLE lab-2 body baked ×0.9 (approach A) — live /purpleusmle stays zoomed until owner QC */
  "/preview/purpleusmle-2",
  /* ZOOM-9b (2026-12-02): PLAB lab-2 body baked ×0.9 (approach A) — live /purpleplab stays zoomed until owner QC */
  "/preview/purpleplab-2",
  /* ZOOM-9c (2026-12-02): AMC lab-2 body baked ×0.9 (approach A) — live /purpleamc stays zoomed until owner QC */
  "/preview/purpleamc-2",
  /* ZOOM-LIVE-A (2026-12-02, owner GO): live pages switch to their QC-passed zoom-free labs (same body components) */
  "/about",
  "/finance",
  "/scholarship",
  "/error_404",
  "/purpleusmle",
  "/purpleplab",
  "/purpleamc",
  /* ZOOM-10 (2026-12-02, owner GO): USA country lab + live together */
  "/preview/countries-2",
  "/countriesusa",
  /* ZOOM-10b (2026-12-02, owner GO after USA QC): same bake per country fork */
  "/countriesuk",
  "/countriesaus",
  "/countriescanada",
  "/countrieseurope",
  "/countriesfrance",
  "/countriesgermany",
  "/countriesmauritius",
  "/countriesnz",
  "/countriesothers",
  /* ZOOM-11 (2026-12-02, owner GO): Premium Home lab */
  "/preview/purplepremiumhome",
  /* ZOOM-12 (2026-12-02, owner GO): Non-medical lab-2 */
  "/preview/purplenonmedical-2",
  /* ZOOM-13 (2026-12-03, owner GO): USMLE Rotation lab */
  "/preview/usmlerotation-body",
  /* ZOOM-14 (2026-12-03, owner GO): CV Ready lab */
  "/preview/cvreadyprogram",
  /* ZOOM-15 (2026-12-03, owner GO): Uni Tie-up lab */
  "/preview/unitieup",
  /* ZOOM-16 (2026-12-03, owner GO): Student feed labs */
  "/preview/student-feed",
  "/preview/student-feed-anonymous",
  "/preview/student-feed-premium",
  /* ZOOM-17 (2026-12-03, owner GO): Track Progress labs */
  "/preview/feed-track-progress",
  "/preview/feed-track-progress-premium",
  /* ZOOM-18 (2026-12-03, owner GO): Upload Your Docs labs */
  "/preview/upload-your-docs",
  "/preview/upload-your-docs-premium",
  /* ZOOM-19 (2026-12-03, owner GO): Purple Events labs */
  "/preview/purpleevents-lite",
  "/preview/purpleevents-face",
  /* ZOOM-20 (2026-12-03, owner GO): Courses lab */
  "/preview/programs-courses",
  /* LIVE-8 (2026-12-03, owner GO): live pages whose labs passed QC */
  "/purplepremiumhome",
  "/purplenonmedical",
  "/usmlerotation",
  "/cvreadyprogram",
  "/unitieup",
  "/student/dashboard",
  "/feed_track_progress",
  "/upload_your_doc",
  /* LB-LAB (2026-12-26): Loopboard lab is built zoom-free from day one */
  "/preview/loopboard",
  /* LB-4 (2026-12-27): live Loopboard, zoom-free like the lab */
  "/preview/loopboard-live",
]);

export type DocumentProfile = {
  /** Preview labs: no Hostinger main.js / anime driver. */
  isPreviewLab: boolean;
  /** Workspace shell: no Hostinger main.js / anime driver. */
  isWorkspaceSurface: boolean;
  /** Owned split CSS instead of Hostinger style.css + responsive.css (+ vendors/icon CSS). */
  isOwnedSplitRoute: boolean;
  /** ZOOM-2: owned-split route rendered at zoom 1 (legacy html zoom switched off). */
  isZoomFree: boolean;
  /** Hostinger vendors.min.js + main.js: skipped on labs, owned-split routes, and workspace. */
  skipLegacyChromeScripts: boolean;
  /** Stable id of what the root layout loads; two routes with the same key can share a document. */
  key: DocumentProfileKey;
};

export type DocumentProfileKey = `${"owned" | "owned-nozoom" | "hostinger"}|${"scripts" | "noscripts"}`;

/** Key for the unknown-URL 404 (src/app/global-not-found.tsx builds its own owned-only <html>). */
/** ZOOM-LIVE-A: unknown URLs render the same zoom-free 404 as live /error_404. */
export const GLOBAL_NOT_FOUND_PROFILE_KEY: DocumentProfileKey = "owned-nozoom|noscripts";

export function documentProfile(pathname: string, zoomFreeRoutes: ReadonlySet<string> = ZOOM_FREE_ROUTES): DocumentProfile {
  const isPreviewLab = pathname.startsWith("/preview");
  const isWorkspaceSurface = pathname === "/workspace" || pathname.startsWith("/workspace/");
  const isOwnedSplitRoute = OWNED_SPLIT_ROUTES.has(pathname);
  const isZoomFree = isOwnedSplitRoute && zoomFreeRoutes.has(pathname);
  const skipLegacyChromeScripts = isPreviewLab || isOwnedSplitRoute || isWorkspaceSurface;
  const css = isZoomFree ? "owned-nozoom" : isOwnedSplitRoute ? "owned" : "hostinger";
  return {
    isPreviewLab,
    isWorkspaceSurface,
    isOwnedSplitRoute,
    isZoomFree,
    skipLegacyChromeScripts,
    key: `${css}|${skipLegacyChromeScripts ? "noscripts" : "scripts"}`
  };
}

export function documentProfileKey(pathname: string): DocumentProfileKey {
  return documentProfile(pathname).key;
}

/** Paths the click guard must never touch (own handlers or not pages). */
const GUARD_SKIP_PREFIXES = ["/api/", "/_next/", "/assets/"];
const GUARD_SKIP_EXACT = new Set(["/logout"]);

/**
 * Decides whether a same-origin navigation from the current document to `targetPathname`
 * must be a full page load. Pure — unit tested.
 */
export function needsFullDocumentLoad(currentKey: string | null | undefined, targetPathname: string): boolean {
  if (!currentKey) return false;
  if (GUARD_SKIP_EXACT.has(targetPathname)) return false;
  if (GUARD_SKIP_PREFIXES.some((prefix) => targetPathname.startsWith(prefix))) return false;
  if (/\.[a-z0-9]{2,5}$/i.test(targetPathname)) return false;
  return documentProfileKey(targetPathname) !== currentKey;
}
