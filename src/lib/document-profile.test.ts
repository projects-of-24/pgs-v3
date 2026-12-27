import { describe, expect, it } from "vitest";
import {
  GLOBAL_NOT_FOUND_PROFILE_KEY,
  OWNED_SPLIT_ROUTES,
  ZOOM_FREE_ROUTES,
  documentProfile,
  documentProfileKey,
  needsFullDocumentLoad
} from "./document-profile";

describe("documentProfile (ZOOM-1)", () => {
  it("keeps the root layout's previous rules", () => {
    expect(documentProfile("/about")).toMatchObject({ isOwnedSplitRoute: true, skipLegacyChromeScripts: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/purpleevents")).toMatchObject({ isOwnedSplitRoute: false, skipLegacyChromeScripts: false, key: "hostinger|scripts" });
    expect(documentProfile("/preview/purpleevents-session")).toMatchObject({ isPreviewLab: true, isOwnedSplitRoute: false, key: "hostinger|noscripts" });
    expect(documentProfile("/workspace/students")).toMatchObject({ isWorkspaceSurface: true, key: "hostinger|noscripts" });
    expect(documentProfile("/ops")).toMatchObject({ key: "hostinger|scripts" });
    expect(documentProfile("")).toMatchObject({ key: "hostinger|scripts" });
  });

  it("carries the full owned-split route list (moved from layout.tsx unchanged)", () => {
    expect(OWNED_SPLIT_ROUTES.size).toBe(60); // + /preview/loopboard + /preview/loopboard-live (LB-LAB, LB-4) · + /preview/programs-courses (HR-courses-2) · + 8 live pages (LIVE-8) · + 2 purple-events labs (HR-events-2) · + 2 upload-your-docs labs (HR-uyd-2) · + 2 track-progress labs (HR-ftp-2) · + 3 student-feed labs (HR-feed-2) · + /preview/unitieup (HR-unitieup-2) · + /preview/purplepremiumhome (HR-premiumhome-2) + /preview/usmlerotation-body (HR-usmlerotation-2)
    for (const route of ["/preview/countries"]) {
      expect(documentProfileKey(route)).toBe("owned|noscripts");
    }
    // ZOOM-6 LIVE + ZOOM-LIVE-A: owned split, but zoom-free
    for (const route of ["/explorecountries", "/purpleusmle", "/error_404", "/preview/cvreadyprogram" /* ZOOM-14 */, "/preview/purpleevents-lite", "/preview/purpleevents-face" /* ZOOM-19 */, "/preview/programs-courses" /* ZOOM-20 */]) expect(documentProfileKey(route)).toBe("owned-nozoom|noscripts");
    expect(documentProfileKey("/programsfull")).toBe("hostinger|scripts");
    for (const route of ["/purplepremiumhome", "/cvreadyprogram", "/student/dashboard", "/upload_your_doc" /* LIVE-8 */]) expect(documentProfileKey(route)).toBe("owned-nozoom|noscripts");
    expect(documentProfileKey("/preview/purplepremiumhome")).toBe("owned-nozoom|noscripts");
  });

  it("unknown-URL 404 is owned CSS without legacy scripts, zoom-free like live /error_404 (ZOOM-LIVE-A)", () => {
    expect(GLOBAL_NOT_FOUND_PROFILE_KEY).toBe("owned-nozoom|noscripts");
    expect(GLOBAL_NOT_FOUND_PROFILE_KEY).toBe(documentProfileKey("/error_404"));
  });
});

describe("needsFullDocumentLoad", () => {
  it("forces a full load when crossing Hostinger ↔ owned", () => {
    expect(needsFullDocumentLoad("hostinger|scripts", "/about")).toBe(true);
    expect(needsFullDocumentLoad("owned|noscripts", "/purpleevents")).toBe(true);
  });

  it("forces a full load when only the legacy-script side differs", () => {
    expect(needsFullDocumentLoad("hostinger|scripts", "/workspace")).toBe(true);
    expect(needsFullDocumentLoad("hostinger|noscripts", "/ops")).toBe(true);
  });

  it("keeps fast client navigation inside the same profile", () => {
    expect(needsFullDocumentLoad("owned|noscripts", "/preview/countries")).toBe(false);
    expect(needsFullDocumentLoad("hostinger|scripts", "/purpleevents")).toBe(false);
  });

  it("never touches logout, API, asset or file links, or an unknown document", () => {
    expect(needsFullDocumentLoad("owned|noscripts", "/logout")).toBe(false);
    expect(needsFullDocumentLoad("owned|noscripts", "/api/student/profile")).toBe(false);
    expect(needsFullDocumentLoad("owned|noscripts", "/assets/img/logo.png")).toBe(false);
    expect(needsFullDocumentLoad("owned|noscripts", "/brochure.pdf")).toBe(false);
    expect(needsFullDocumentLoad(null, "/about")).toBe(false);
  });
});

describe("ZOOM-2 zoom-free switch", () => {
  it("ZOOM-3…9 labs + live Explore + ZOOM-LIVE-A live pages + ZOOM-10 all countries are zoom-free", () => {
    expect([...ZOOM_FREE_ROUTES]).toEqual(["/preview/header", "/preview/error-404", "/preview/about", "/preview/explorecountries", "/explorecountries", "/preview/finance", "/preview/scholarship", "/preview/purpleusmle-2", "/preview/purpleplab-2", "/preview/purpleamc-2", "/about", "/finance", "/scholarship", "/error_404", "/purpleusmle", "/purpleplab", "/purpleamc", "/preview/countries-2", "/countriesusa", "/countriesuk", "/countriesaus", "/countriescanada", "/countrieseurope", "/countriesfrance", "/countriesgermany", "/countriesmauritius", "/countriesnz", "/countriesothers", "/preview/purplepremiumhome", "/preview/purplenonmedical-2", "/preview/usmlerotation-body", "/preview/cvreadyprogram", "/preview/unitieup", "/preview/student-feed", "/preview/student-feed-anonymous", "/preview/student-feed-premium", "/preview/feed-track-progress", "/preview/feed-track-progress-premium", "/preview/upload-your-docs", "/preview/upload-your-docs-premium", "/preview/purpleevents-lite", "/preview/purpleevents-face", "/preview/programs-courses", "/purplepremiumhome", "/purplenonmedical", "/usmlerotation", "/cvreadyprogram", "/unitieup", "/student/dashboard", "/feed_track_progress", "/upload_your_doc", "/preview/loopboard", "/preview/loopboard-live"]);
    expect(documentProfile("/finance")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/countriesusa")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/countriesuk")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/explorecountries")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/preview/header")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/preview/about")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/about")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/error_404")).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
  });

  it("a listed owned route becomes zoom-free with its own profile key", () => {
    const list = new Set(["/preview/header"]);
    expect(documentProfile("/preview/header", list)).toMatchObject({ isZoomFree: true, key: "owned-nozoom|noscripts" });
    expect(documentProfile("/about", list)).toMatchObject({ isZoomFree: false, key: "owned|noscripts" });
  });

  it("never applies to Hostinger-CSS routes (their style.css keeps the zoom)", () => {
    expect(documentProfile("/purpleevents", new Set(["/purpleevents"]))).toMatchObject({ isZoomFree: false, key: "hostinger|scripts" });
  });

  it("crossing zoomed ↔ zoom-free owned pages forces a full load", () => {
    expect(needsFullDocumentLoad("owned-nozoom|noscripts", "/preview/countries")).toBe(true);
  });
});
