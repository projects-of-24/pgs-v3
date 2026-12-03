import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { getCmsPreviewRevision } from "@/lib/content-preview";
import { defaultPageContent } from "@/lib/content";
import { defaultPublicContent, type PublicContentSlug } from "@/lib/public-content";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/public-site";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

const slugRoutes: Record<string, string> = {
  home: "/",
  countriesusa: "/countriesusa",
  about: "/about",
  contact: "/contact",
  countriesaus: "/countriesaus",
  countriescanada: "/countriescanada",
  countrieseurope: "/countrieseurope",
  countriesfrance: "/countriesfrance",
  countriesgermany: "/countriesgermany",
  countriesmauritius: "/countriesmauritius",
  countriesnz: "/countriesnz",
  countriesothers: "/countriesothers",
  countriesuk: "/countriesuk",
  cvreadyprogram: "/cvreadyprogram",
  explorecountries: "/explorecountries",
  finance: "/finance",
  "forgot-password": "/forgot_password",
  login: "/login",
  "program-detail": "/programsfull/program",
  purpleamc: "/purpleamc",
  purpleboard: "/purpleboard",
  purpleevents: "/purpleevents",
  "purpleevents-session": "/purpleevents/session",
  purplenonmedical: "/purplenonmedical",
  purpleplab: "/purpleplab",
  purplepremiumhome: "/purplepremiumhome",
  purpleusme: "/purpleusmle",
  scholarship: "/scholarship",
  simplehome: "/simplehome",
  signup: "/singup",
  studentresources: "/studentresources",
  unitieup: "/unitieup",
  usmlerotation: "/usmlerotation",
  "reset-password": "/reset_password",
  "change-password": "/change_password",
  "error-404": "/error_404"
};

/** SEO-2: reverse lookup (route → CMS slug) for sitemap-driven files such as /llms.txt. */
export function cmsSlugForRoute(route: string): string | null {
  for (const [slug, path] of Object.entries(slugRoutes)) if (path === route) return slug;
  return null;
}

export function cmsRouteForSlug(slug: string): string {
  return slugRoutes[slug] ?? `/${slug}`;
}

export function cmsPreviewRouteForSlug(slug: string): string {
  if (slug === "program-detail") return "/programsfull/program/preview";
  if (slug === "purpleevents-session") return "/purpleevents/session/preview";
  return cmsRouteForSlug(slug);
}

export function fallbackSeo(slug: string): { title: string; description: string } {
  if (slug in defaultPublicContent) {
    const content = defaultPublicContent[slug as PublicContentSlug];
    return { title: content.seoTitle, description: content.seoDescription };
  }
  if (slug === "home") {
    /* SEO-2: was "Get your details here" (a form heading) — now the brand + site description. */
    return { title: SITE_TITLE, description: SITE_DESCRIPTION };
  }
  if (slug === "countriesusa") {
    return { title: "Study in the USA", description: defaultPageContent.countriesusa.subtitle };
  }
  return { title: slug.replaceAll("-", " "), description: "PurpleGuide" };
}

export function mergeCmsSeo(
  fallback: { title: string; description: string },
  page: { seo_title?: string | null; seo_description?: string | null; open_graph?: unknown } | null
): Metadata {
  let title = fallback.title;
  let description = fallback.description;
  if (page) {
    if (typeof page.seo_title === "string" && page.seo_title.trim()) title = page.seo_title.trim();
    if (typeof page.seo_description === "string" && page.seo_description.trim()) description = page.seo_description.trim();
  }
  let ogTitle = title;
  let ogDescription = description;
  const openGraph = page?.open_graph && typeof page.open_graph === "object" ? page.open_graph as Record<string, unknown> : {};
  if (typeof openGraph.title === "string" && openGraph.title.trim()) ogTitle = openGraph.title.trim();
  if (typeof openGraph.description === "string" && openGraph.description.trim()) ogDescription = openGraph.description.trim();
  return { title, description, openGraph: { title: ogTitle, description: ogDescription } };
}

const PER_ID_SLUGS = new Set(["program-detail", "purpleevents-session"]);

export async function cmsMetadata(slug: string): Promise<Metadata> {
  const fallback = fallbackSeo(slug);
  const config = getSupabasePublicConfig();
  let page: { seo_title?: string | null; seo_description?: string | null; open_graph?: unknown } | null = null;
  const preview = await getCmsPreviewRevision(slug);
  if (preview) page = preview;
  if (!page && config) {
    const client = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await client.from("cms_pages").select("seo_title,seo_description,open_graph,status").eq("slug", slug).eq("status", "published").maybeSingle();
    page = data;
  }
  const metadata = mergeCmsSeo(fallback, page);
  const path = cmsRouteForSlug(slug);
  return {
    ...metadata,
    /* SEO-1: canonical = the page's own clean URL (no query strings / legacy aliases). Per-id templates
       (program-detail, purpleevents-session) share one slug, so they get no canonical here. */
    ...(PER_ID_SLUGS.has(slug) ? {} : { alternates: { canonical: path } }),
    openGraph: { ...metadata.openGraph, url: path }
  };
}
