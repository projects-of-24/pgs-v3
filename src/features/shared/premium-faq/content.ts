/**
 * Shared FAQ. One component. USMLE / PLAB / AMC use this fixture.
 * Desktop `17055:12897`. Figma draws 5 rows; the purple slider was only an "if it scrolls" mark.
 * SEO-3 (2026-12-03): rows = owner-approved site FAQ (src/lib/site-faq.ts), replacing the
 * repeated question + Lorem ipsum placeholder.
 */
import { PREMIUM_FAQ_IDS, siteFaq } from "@/lib/site-faq";

export const PREMIUM_FAQ = {
  title: "FAQ’s",
  items: siteFaq(PREMIUM_FAQ_IDS)
} as const;
