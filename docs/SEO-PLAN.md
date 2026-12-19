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

## SEO-2 — done (2026-12-03, owner brief: one-stop guide · short/long-term courses · webinars with field leaders · studying with AI · doc portal + mentor)

| Piece | File | What |
|---|---|---|
| Brand copy | `src/lib/public-site.ts` | `SITE_TAGLINE` "Your one-stop guide to studying abroad" · `SITE_TITLE` · `SITE_DESCRIPTION` (153 chars) · `ORGANIZATION` (logo, footer emails, Support Hub phone; socials empty). |
| Root meta | `src/app/layout.tsx` | default title + description (was "#PGS" / "PurpleGuide parity-proof migration"), `siteName`, `en_IN`. |
| Home title | `src/lib/cms-metadata.ts` | was "Get your details here" (a form heading). |
| Page descriptions | `src/lib/public-content.ts` | rewritten for About, Explore, 10 countries, Finance, Scholarship, CV Ready, Events, Premium, 4 pathways (was "USMLE Pathway pathway guidance"), Rotations, Uni Tie-up. "Study in Abroad" → "Study Abroad: More Countries". Meta only — no visible page text changed. CMS `cms_pages` SEO fields still override when published. |
| Organization JSON-LD | `src/app/layout.tsx` | `EducationalOrganization`: logo, slogan, description, contact points (footer "General Enquiries" emails + phone). |
| GEO | `src/app/llms.txt/route.ts` + `src/lib/llms-txt.ts` | `/llms.txt` (llmstxt.org): summary + every sitemap page grouped, with its description + contact. Built from the same data as sitemap/meta. |

## Found — needs owner (not changed)

1. ~~Root description~~ — done in SEO-2.
2. **FAQ copy is placeholder on live pages** — shared Premium FAQ = "Lorem ipsum…"; Finance repeats one question with filler answers; About FAQ has empty Learning / Refund tabs. FAQPage JSON-LD held back until real Q&A is approved (draft below).
3. **Socials** (Instagram etc.) — not in the repo (footer icons link to `#`). Owner to send URLs → `ORGANIZATION.sameAs` + footer links.
4. **Phone** `+91 95665 66298` — already shown on live Support Hub blocks; used in JSON-LD + llms.txt. Owner to confirm it is the public line.
5. **Policy pages** — footer "Privacy Policy / Terms & Conditions / Refund Policy" link to `#`. Razorpay and Stripe both require these (plus a contact page) to be live before payments are approved. Needs the owner's real rules — never invented.

## SEO-3 — site FAQ (owner APPROVED 2026-12-03 · built on `feat/seo-3`)

Source of truth: `src/lib/site-faq.ts`. About tabs: Programme Details = Q1, Q2, Q3, Q7, Q8 · Programme Learning Experience = Q4, Q5, Q6 · Refund = empty. Premium FAQs (USMLE/PLAB/AMC shared + Non-medical) = Q1, Q2, Q5, Q7, Q8. FAQPage JSON-LD on `/about` only (one page per Q&A set). `/llms.txt` gets a `## FAQ` section. About closed rows: padding/visibility fix (closed answers peeked once rows had real text).

Written only from the owner brief + what live pages already say. Proposed home: About page FAQ tabs (empty today) + replace the shared Premium FAQ "Lorem ipsum", then FAQPage JSON-LD from the same data.

1. **What is PurpleGuide (#PGS)?** — PurpleGuide is a one-stop guide for students who want to study abroad. We help you choose a country and a course, join webinars with field leaders, find scholarships and funding, and learn how to study well in today's world of AI.
2. **Can I study short-term or long-term courses abroad?** — Both. You can explore short-term courses and CV-Ready programs that build your profile, or long-term study such as Master's, STEM and medical pathways (USMLE, PLAB, AMC).
3. **Which countries do you cover?** — The USA, UK, Canada, Australia, Europe, Germany, France, New Zealand, Mauritius and more. Each country page covers admissions, costs, visas and scholarships.
4. **What are PurpleGuide webinars?** — Live sessions with leaders from the field. See upcoming topics and facilitators and book a seat on Purple Events.
5. **How does the document portal work?** — With Purple Premium you get a private workspace: upload your documents, see what is still needed, and your PurpleGuide mentor reviews them and guides you on the next step.
6. **Why do you teach studying with AI?** — AI tools are now part of how students learn. We guide you on how to use them well — to study, plan and prepare — while building your own skills.
7. **Do you help with funding and scholarships?** — Yes. See Study Abroad Finance for education-loan guidance and the #PGS Scholarship Guide for scholarships.
8. **How do I contact PurpleGuide?** — Email hello@purpleguide.study or connect@purpleguide.study, or call +91 95665 66298.
9. **Refunds and cancellations** — *blank until the owner's refund policy exists (needs: what is refundable — Premium / courses / events; time window; how to request; processing time).*

## Next (proposals, not approved)

- **SEO-4** `Course` / `Event` JSON-LD on `/programsfull/program/:id` + `/purpleevents/session/:id` (from CMS catalog rows) + per-id canonicals — with the Events/Courses cutover.
- **SEO-5** `BreadcrumbList` on country + program pages.
- **AEO** content: one clear question-and-answer paragraph per key page (owner copy).
- Search Console: submit `https://www.purpleguide.study/sitemap.xml` after deploy (owner account).

- **POLICY-1** Terms · Privacy · Refund/Cancellation · Delivery pages + footer links (Razorpay/Stripe India) — needs owner refund answers (refundable? · conditions · how to request · timeline) + price list.
