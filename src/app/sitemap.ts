/**
 * SEO-1 (2026-12-03): /sitemap.xml — public, indexable pages only (see SITEMAP_ROUTES in src/lib/public-site.ts).
 * No lastModified: we don't have a true per-page edit date yet (inventing one hurts more than it helps).
 */
import type { MetadataRoute } from "next";
import { PUBLIC_SITE_ORIGIN, SITEMAP_ROUTES } from "@/lib/public-site";

export default function sitemap(): MetadataRoute.Sitemap {
  return SITEMAP_ROUTES.map((route) => ({
    url: route === "/" ? `${PUBLIC_SITE_ORIGIN}/` : `${PUBLIC_SITE_ORIGIN}${route}`
  }));
}
