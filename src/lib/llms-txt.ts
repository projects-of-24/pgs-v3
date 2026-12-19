/**
 * GEO-1 (SEO-2, 2026-12-03): builds /llms.txt — plain-text site guide for AI assistants and answer engines.
 * Format: llmstxt.org (H1 name · > summary · sections of links with one-line notes).
 * Built from the same sources as the sitemap + meta descriptions, so it cannot drift from the site.
 */
import { cmsSlugForRoute, fallbackSeo } from "@/lib/cms-metadata";
import {
  ORGANIZATION,
  PUBLIC_SITE_ORIGIN,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITEMAP_ROUTES
} from "@/lib/public-site";
import { SITE_FAQ } from "@/lib/site-faq";

const SECTIONS: Array<{ heading: string; routes: readonly string[] }> = [
  { heading: "About", routes: ["/", "/about"] },
  {
    heading: "Study destinations",
    routes: [
      "/explorecountries",
      "/countriesusa",
      "/countriesuk",
      "/countriescanada",
      "/countriesaus",
      "/countrieseurope",
      "/countriesgermany",
      "/countriesfrance",
      "/countriesnz",
      "/countriesmauritius",
      "/countriesothers"
    ]
  },
  {
    heading: "Courses, programs and webinars",
    routes: ["/cvreadyprogram", "/purpleevents", "/usmlerotation"]
  },
  {
    heading: "Purple Premium pathways (mentor-guided)",
    routes: ["/purplepremiumhome", "/purpleusmle", "/purpleplab", "/purpleamc", "/purplenonmedical"]
  },
  { heading: "Funding and scholarships", routes: ["/finance", "/scholarship"] },
  { heading: "For universities", routes: ["/unitieup"] }
];

function line(route: string): string {
  const slug = cmsSlugForRoute(route) ?? (route === "/" ? "home" : route.slice(1));
  const { title, description } = fallbackSeo(slug);
  const url = route === "/" ? `${PUBLIC_SITE_ORIGIN}/` : `${PUBLIC_SITE_ORIGIN}${route}`;
  return `- [${title}](${url}): ${description}`;
}

export function buildLlmsTxt(): string {
  const listed = new Set(SECTIONS.flatMap((section) => section.routes));
  const missing = SITEMAP_ROUTES.filter((route) => !listed.has(route));
  const parts = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    "Students use PurpleGuide to choose a country and course, join webinars with field leaders, find scholarships and funding, and — with Purple Premium — upload their documents to a private portal where a PurpleGuide mentor guides them step by step.",
    "",
    ...SECTIONS.flatMap((section) => [`## ${section.heading}`, "", ...section.routes.map(line), ""]),
    ...(missing.length ? ["## Other pages", "", ...missing.map(line), ""] : []),
    "## FAQ",
    "",
    ...SITE_FAQ.flatMap((item) => [`### ${item.question}`, "", item.answer, ""]),
    "## Contact",
    "",
    ...ORGANIZATION.emails.map((email) => `- Email: ${email}`),
    `- Phone: ${ORGANIZATION.telephone}`,
    `- Website: ${PUBLIC_SITE_ORIGIN}/`,
    ""
  ];
  return parts.join("\n");
}
