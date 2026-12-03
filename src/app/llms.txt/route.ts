/**
 * GEO-1 (SEO-2, 2026-12-03): /llms.txt — see src/lib/llms-txt.ts.
 */
import { buildLlmsTxt } from "@/lib/llms-txt";

export function GET(): Response {
  return new Response(buildLlmsTxt(), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600"
    }
  });
}
