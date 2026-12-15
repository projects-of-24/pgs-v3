import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { loadPopupText, loadQuickCallText } from "@/lib/popup-text-server";
import { resolvePopupVisitor } from "@/lib/popup-visitor-server";
import { studentBooking } from "@/lib/quick-call-server";
import { logServerError } from "@/lib/server-security";
import { hasPopupText } from "@/features/popups/popup-text";
import { isQuickCall } from "@/features/popups/quick-call-text";

export const dynamic = "force-dynamic";

/**
 * GET /api/popups/text/:popup → { audience, text, shown, ask }. Public.
 * The words a Super Admin set for this visitor: not logged in, Standard or Premium (from the session).
 * `ask`: the name, email and phone rows to show; a logged-in student's details come from their account.
 * Quick Call also answers `account` for a logged-in student (shown on "ready to book"): their own details only,
 * and `booked` when they already have a call to come (one call each).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ popup: string }> }) {
  const { popup } = await params;
  const quickCall = isQuickCall(popup);
  if (!quickCall && !hasPopupText(popup)) return jsonError("Popup not found.", 404);
  try {
    const visitor = await resolvePopupVisitor();
    const words = quickCall ? await loadQuickCallText(visitor.audience) : await loadPopupText(popup, visitor.audience);
    const account = quickCall && visitor.audience === "standard" ? visitor.account : undefined;
    // One call each: a student with a call still to come opens on "You're booked!".
    const booked = account && visitor.userId ? await studentBooking(visitor.userId, account.email ?? "") : null;
    return NextResponse.json(
      { ok: true, audience: visitor.audience, ...words, ask: visitor.ask, ...(account ? { account } : {}), ...(booked ? { booked } : {}) },
      { headers: { "cache-control": "private, no-store" } }
    );
  } catch (error) {
    logServerError("popup_text_read_failed", error, { popup });
    return jsonError("The popup words could not be loaded.", 503);
  }
}
