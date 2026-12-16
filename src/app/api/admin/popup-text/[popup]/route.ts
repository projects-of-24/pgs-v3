import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { loadPopupTextForAdmin, loadQuickCallTextForAdmin, savePopupText, saveQuickCallText } from "@/lib/popup-text-server";
import { PopupHttpError, popupApiError, requirePopupManager } from "@/lib/popups-server";
import { hasPopupText, isAudience } from "@/features/popups/popup-text";
import { isQuickCall, type QuickCallKey } from "@/features/popups/quick-call-text";

type Context = { params: Promise<{ popup: string }> };

async function popupFrom({ params }: Context) {
  const { popup } = await params;
  if (isQuickCall(popup)) return popup as QuickCallKey;
  if (!hasPopupText(popup)) throw new PopupHttpError(404, "Popup not found.");
  return popup;
}

/** ?audience=anonymous | standard | premium (not logged in, logged in, Premium). */
function audienceFrom(request: Request) {
  const audience = new URL(request.url).searchParams.get("audience") ?? "anonymous";
  if (!isAudience(audience)) throw new PopupHttpError(400, "Choose Anonymous, Standard or Premium.");
  return audience;
}

/** GET /api/admin/popup-text/:popup?audience= → { text, shown, updatedAt } */
export async function GET(request: Request, context: Context) {
  try {
    await requirePopupManager();
    const popup = await popupFrom(context);
    const audience = audienceFrom(request);
    return NextResponse.json({ ok: true, ...(isQuickCall(popup) ? await loadQuickCallTextForAdmin(audience, popup) : await loadPopupTextForAdmin(popup, audience)) });
  } catch (error) {
    return popupApiError(error);
  }
}

/** PUT /api/admin/popup-text/:popup?audience= { text, shown } → { text, shown, updatedAt } or 422 { errors } */
export async function PUT(request: Request, context: Context) {
  try {
    await requirePopupManager();
    const popup = await popupFrom(context);
    const audience = audienceFrom(request);
    const input = await readJsonObject(request, 12_000).catch(() => { throw new PopupHttpError(400, "Invalid request."); });
    const result = isQuickCall(popup) ? await saveQuickCallText(audience, input, popup) : await savePopupText(popup, audience, input);
    if (!result.ok) return NextResponse.json({ ok: false, message: "Check the words marked in red.", errors: result.errors }, { status: 422 });
    return NextResponse.json(result);
  } catch (error) {
    return popupApiError(error);
  }
}
