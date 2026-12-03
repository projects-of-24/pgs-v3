/**
 * SEO-1 (2026-12-03): one source of truth for the public site address + what search engines may crawl.
 * www is canonical (apex `purpleguide.study` 308-redirects to www on Vercel).
 * Fixed origin on purpose: preview deployments must point canonical/OG at production, never at *.vercel.app.
 */
import { normalizeHostname, resolveStaffHost } from "@/lib/staff-hosts";

export const PUBLIC_SITE_ORIGIN = "https://www.purpleguide.study";

const PUBLIC_INDEX_HOSTS = new Set(["www.purpleguide.study", "purpleguide.study"]);

/** Only the production public hosts are indexable. Staff hosts, Vercel previews and localhost are not. */
export function isPublicIndexHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const hostname = normalizeHostname(host);
  if (resolveStaffHost(hostname)) return false;
  return PUBLIC_INDEX_HOSTS.has(hostname);
}

/**
 * Private / tool surfaces — never crawled (they are login-gated or labs; listing them only wastes crawl budget).
 * Student pages match next.config.ts privateHeaders (no-store).
 */
export const ROBOTS_DISALLOW = [
  "/admin",
  "/ops",
  "/cms",
  "/api",
  "/auth",
  "/preview",
  "/sanity",
  "/student",
  "/dashboard",
  "/feed_track_progress",
  "/upload_your_doc",
  "/saved",
  "/notifications",
  "/singup",
  "/change_password",
  "/reset_password",
  "/studio",
  "/workspace",
  "/mentor",
  "/portal",
  "/Search"
] as const;

/**
 * Public, indexable pages in the sitemap: home + every public page on the new React/owned-CSS system
 * (SEO-1 scope) + Purple Events listing. Student pages, auth pages, labs and per-id detail pages are excluded.
 */
export const SITEMAP_ROUTES = [
  "/",
  "/about",
  "/explorecountries",
  "/countriesusa",
  "/countriesuk",
  "/countriescanada",
  "/countriesaus",
  "/countrieseurope",
  "/countriesfrance",
  "/countriesgermany",
  "/countriesmauritius",
  "/countriesnz",
  "/countriesothers",
  "/finance",
  "/scholarship",
  "/purplepremiumhome",
  "/purpleusmle",
  "/purpleplab",
  "/purpleamc",
  "/purplenonmedical",
  "/usmlerotation",
  "/cvreadyprogram",
  "/unitieup",
  "/purpleevents"
] as const;
