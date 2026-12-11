import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { loadPopupLabels } from "@/lib/popups-server";
import { logServerError } from "@/lib/server-security";
import { isOptionListKey } from "@/features/popups/popup-registry";

export const dynamic = "force-dynamic";

/** GET /api/popups/:key → { options: string[] }. Public: the dropdown of a website popup. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isOptionListKey(key)) return jsonError("Popup not found.", 404);
  try {
    return NextResponse.json({ ok: true, options: await loadPopupLabels(key) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    logServerError("popup_options_read_failed", error, { popup: key });
    return jsonError("The options could not be loaded.", 503);
  }
}
