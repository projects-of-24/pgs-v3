/**
 * SEO-1 (2026-12-03): /robots.txt — host-aware.
 * www / apex: crawl public pages, skip private + tool surfaces, point at the sitemap.
 * studio. / workspace. / *.vercel.app previews / localhost: block everything (staff tools and previews must never be indexed).
 */
import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { isPublicIndexHost, PUBLIC_SITE_ORIGIN, ROBOTS_DISALLOW } from "@/lib/public-site";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get("host");
  if (!isPublicIndexHost(host)) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...ROBOTS_DISALLOW] },
    sitemap: `${PUBLIC_SITE_ORIGIN}/sitemap.xml`,
    host: PUBLIC_SITE_ORIGIN
  };
}
