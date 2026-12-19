import { describe, expect, it } from "vitest";
import { ABOUT_FAQ, ABOUT_FAQ_TAB_IDS } from "@/features/about/content";
import { PREMIUM_NONMEDICAL_FAQ } from "@/features/premium-nonmedical/content";
import { PREMIUM_FAQ } from "@/features/shared/premium-faq/content";
import { buildLlmsTxt } from "@/lib/llms-txt";
import { PREMIUM_FAQ_IDS, SITE_FAQ, faqPageJsonLd, siteFaq } from "@/lib/site-faq";

describe("site FAQ (SEO-3)", () => {
  it("has unique ids and no placeholder copy", () => {
    expect(new Set(SITE_FAQ.map((f) => f.id)).size).toBe(SITE_FAQ.length);
    for (const item of SITE_FAQ) {
      expect(item.question.trim()).not.toBe("");
      expect(item.answer.trim()).not.toBe("");
      expect(`${item.question} ${item.answer}`).not.toMatch(/lorem|ipsum|owner to confirm|TODO/i);
    }
  });

  it("Premium FAQs show 5 distinct site questions (no repeated placeholder)", () => {
    for (const faq of [PREMIUM_FAQ, PREMIUM_NONMEDICAL_FAQ]) {
      expect(faq.items).toHaveLength(5);
      expect(new Set(faq.items.map((i) => i.question)).size).toBe(5);
      expect(faq.items.map((i) => i.id)).toEqual([...PREMIUM_FAQ_IDS]);
    }
  });

  it("About tabs carry the site FAQ; refund tab stays empty until the owner's policy exists", () => {
    const shown = ABOUT_FAQ.tabs.flatMap((t) => t.items.map((i) => i.answer));
    expect(shown).toEqual(siteFaq(Object.values(ABOUT_FAQ_TAB_IDS).flat()).map((i) => i.answer));
    expect(ABOUT_FAQ.tabs.find((t) => t.id === "refund")?.items).toEqual([]);
    expect(ABOUT_FAQ.tabs.every((t) => t.items.every((i) => i.answer.trim() !== ""))).toBe(true);
  });

  it("FAQPage JSON-LD mirrors the visible Q&As", () => {
    const ld = faqPageJsonLd(siteFaq(["what-is-pgs", "contact"]));
    expect(ld["@type"]).toBe("FAQPage");
    expect(ld.mainEntity).toHaveLength(2);
    expect(ld.mainEntity[0]).toMatchObject({ "@type": "Question", name: "What is PurpleGuide (#PGS)?" });
  });

  it("llms.txt lists every FAQ question", () => {
    const text = buildLlmsTxt();
    for (const item of SITE_FAQ) expect(text).toContain(`### ${item.question}`);
  });
});
