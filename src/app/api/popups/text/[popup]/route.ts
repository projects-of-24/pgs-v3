import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { loadPopupText } from "@/lib/popup-text-server";
import { resolvePopupVisitor } from "@/lib/popup-visitor-server";
import { logServerError } from "@/lib/server-security";
import { hasPopupText } from "@/features/popups/popup-text";

export const dynamic = "force-dynamic";

/**
 * GET /api/popups/text/:popup → { audience, text, shown, ask }. Public.
 * The words a Super Admin set for this visitor: not logged in, Standard or Premium (from the session).
 * `ask`: the name, email and phone rows to show; a logged-in student's details come from their account.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ popup: string }> }) {
  const { popup } = await params;
  if (!hasPopupText(popup)) return jsonError("Popup not found.", 404);
  try {
    const visitor = await resolvePopupVisitor();
    const words = await loadPopupText(popup, visitor.audience);
    return NextResponse.json(
      { ok: true, audience: visitor.audience, ...words, ask: visitor.ask },
      { headers: { "cache-control": "private, no-store" } }
    );
  } catch (error) {
    logServerError("popup_text_read_failed", error, { popup });
    return jsonError("The popup words could not be loaded.", 503);
  }
}
