/**
 * SEO-3 (2026-12-03): one source of truth for the site FAQ — owner-approved copy (docs/SEO-PLAN.md).
 * Feeds: About FAQ tabs · Premium FAQs (USMLE/PLAB/AMC + Non-medical) · FAQPage JSON-LD on /about · /llms.txt.
 * Refund Q&A stays out until the owner's refund policy exists (never invent).
 */
export type SiteFaqItem = { id: string; question: string; answer: string };

export const SITE_FAQ = [
  {
    id: "what-is-pgs",
    question: "What is PurpleGuide (#PGS)?",
    answer:
      "PurpleGuide is a one-stop guide for students who want to study abroad. We help you choose a country and a course, join webinars with field leaders, find scholarships and funding, and learn how to study well in today’s world of AI."
  },
  {
    id: "short-long-term",
    question: "Can I study short-term or long-term courses abroad?",
    answer:
      "Both. You can explore short-term courses and CV-Ready programs that build your profile, or long-term study such as Master’s, STEM and medical pathways (USMLE, PLAB, AMC)."
  },
  {
    id: "countries",
    question: "Which countries do you cover?",
    answer:
      "The USA, UK, Canada, Australia, Europe, Germany, France, New Zealand, Mauritius and more. Each country page covers admissions, costs, visas and scholarships."
  },
  {
    id: "webinars",
    question: "What are PurpleGuide webinars?",
    answer:
      "Live sessions with leaders from the field. See upcoming topics and facilitators and book a seat on Purple Events."
  },
  {
    id: "document-portal",
    question: "How does the document portal work?",
    answer:
      "With Purple Premium you get a private workspace: upload your documents, see what is still needed, and your PurpleGuide mentor reviews them and guides you on the next step."
  },
  {
    id: "study-with-ai",
    question: "Why do you teach studying with AI?",
    answer:
      "AI tools are now part of how students learn. We guide you on how to use them well — to study, plan and prepare — while building your own skills."
  },
  {
    id: "funding",
    question: "Do you help with funding and scholarships?",
    answer:
      "Yes. See Study Abroad Finance for education-loan guidance and the #PGS Scholarship Guide for scholarships."
  },
  {
    id: "contact",
    question: "How do I contact PurpleGuide?",
    answer:
      "Email hello@purpleguide.study or connect@purpleguide.study, or call +91 95665 66298."
  }
] as const satisfies readonly SiteFaqItem[];

export type SiteFaqId = (typeof SITE_FAQ)[number]["id"];

export function siteFaq(ids: readonly SiteFaqId[]): SiteFaqItem[] {
  return ids.map((id) => {
    const item = SITE_FAQ.find((f) => f.id === id);
    if (!item) throw new Error(`Unknown site FAQ id: ${id}`);
    return item;
  });
}

/** Premium pages keep their Figma 5-row FAQ; rows = the Premium-relevant site questions. */
export const PREMIUM_FAQ_IDS = [
  "what-is-pgs",
  "short-long-term",
  "document-portal",
  "funding",
  "contact"
] as const satisfies readonly SiteFaqId[];

/** schema.org FAQPage — only on a page that shows the same Q&As (About). */
export function faqPageJsonLd(items: readonly SiteFaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer }
    }))
  };
}
