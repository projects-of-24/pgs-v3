import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { listPopupOptions, PopupHttpError, popupApiError, popupKeyFrom, popupWriteError, requirePopupManager } from "@/lib/popups-server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanOptionLabel, optionLabelError, OPTION_LISTS } from "@/features/popups/popup-registry";

type Context = { params: Promise<{ key: string }> };

/** GET /api/admin/popups/:key → { options } */
export async function GET(_request: Request, { params }: Context) {
  try {
    await requirePopupManager();
    return NextResponse.json({ ok: true, options: await listPopupOptions(popupKeyFrom((await params).key)) });
  } catch (error) {
    return popupApiError(error);
  }
}

/** POST /api/admin/popups/:key { label } → { options } */
export async function POST(request: Request, { params }: Context) {
  try {
    await requirePopupManager();
    const key = popupKeyFrom((await params).key);
    const input = await readJsonObject(request, 2_000).catch(() => { throw new PopupHttpError(400, "Invalid request."); });
    const label = cleanOptionLabel(input.label);
    const problem = optionLabelError(label);
    if (problem) throw new PopupHttpError(422, problem);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from(OPTION_LISTS[key].table).insert({ label });
    if (error) throw popupWriteError(error);
    return NextResponse.json({ ok: true, options: await listPopupOptions(key) }, { status: 201 });
  } catch (error) {
    return popupApiError(error);
  }
}
