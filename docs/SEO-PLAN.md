# SEO / AEO / GEO — living plan

## SEO-1 — done (2026-12-03, owner GO AHEAD SEO-1)

| Piece | File | What |
|---|---|---|
| Site address | `src/lib/public-site.ts` | `PUBLIC_SITE_ORIGIN = https://www.purpleguide.study` (apex 308 → www). Fixed on purpose: Vercel previews point canonical/OG at production. |
| Absolute URLs | `src/app/layout.tsx` `metadataBase` | `og:url` was relative (`/finance`) on live — now absolute. |
| Canonical | `src/lib/cms-metadata.ts` | Every `cmsMetadata(slug)` page gets `<link rel=canonical>` to its clean URL. Skipped for per-id templates (`program-detail`, `purpleevents-session`) — one slug serves many URLs. |
| robots.txt | `src/app/robots.ts` | www/apex: allow public, disallow private + labs (`ROBOTS_DISALLOW`), sitemap link. studio./workspace./*.vercel.app/localhost: `Disallow: /`. Was a 404 page. |
| sitemap.xml | `src/app/sitemap.ts` | 24 URLs: `/` + 22 public pages on the new system + `/purpleevents`. No `lastmod` (no true edit date yet). |
| Structured data | `src/app/layout.tsx` | JSON-LD `Organization` + `WebSite` (name PurpleGuide, alt #PGS, url). No logo/social/contact until owner supplies them. |
| Guard | `src/lib/public-site.test.ts` | hosts, sitemap ⊄ disallow, private paths blocked. |

## Found — needs owner (not changed)

1. **Root description** `src/app/layout.tsx`: "PurpleGuide parity-proof migration" shows on any page without its own SEO description. Owner to give the real one-line site description.
2. **FAQ copy is placeholder on live pages** — shared Premium FAQ = "Lorem ipsum…"; Finance repeats one question with filler answers. FAQPage JSON-LD is held back until real Q&A exists (it would publish the placeholder to Google / AI answers).
3. Organization facts for JSON-LD: logo (dark-on-light), official name spelling, social profiles, contact.

## Next (proposals, not approved)

- **SEO-2** FAQPage JSON-LD from each page's FAQ data — after real FAQ copy.
- **SEO-3** `Course` / `Event` JSON-LD on `/programsfull/program/:id` + `/purpleevents/session/:id` (from CMS catalog rows) + per-id canonicals — with the Events/Courses cutover.
- **SEO-4** `BreadcrumbList` on country + program pages.
- **GEO-1** `/llms.txt` (plain-text site map + what PGS does, for AI crawlers) — needs owner-approved summary text.
- **AEO** content: one clear question-and-answer paragraph per key page (owner copy).
- Search Console: submit `https://www.purpleguide.study/sitemap.xml` after deploy (owner account).
