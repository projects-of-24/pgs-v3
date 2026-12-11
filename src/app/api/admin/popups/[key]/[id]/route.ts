import { NextResponse } from "next/server";
import { readJsonObject, validUuid } from "@/lib/http";
import { listPopupOptions, PopupHttpError, popupApiError, popupKeyFrom, popupWriteError, requirePopupManager } from "@/lib/popups-server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanOptionLabel, optionLabelError, OPTION_LISTS } from "@/features/popups/popup-registry";

type Context = { params: Promise<{ key: string; id: string }> };

async function target(params: Context["params"]) {
  const { key, id } = await params;
  if (!validUuid(id)) throw new PopupHttpError(404, "Option not found.");
  return { key: popupKeyFrom(key), id };
}

/** PATCH /api/admin/popups/:key/:id { label } → { options } */
export async function PATCH(request: Request, { params }: Context) {
  try {
    await requirePopupManager();
    const { key, id } = await target(params);
    const input = await readJsonObject(request, 2_000).catch(() => { throw new PopupHttpError(400, "Invalid request."); });
    const label = cleanOptionLabel(input.label);
    const problem = optionLabelError(label);
    if (problem) throw new PopupHttpError(422, problem);
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.from(OPTION_LISTS[key].table).update({ label }).eq("id", id).select("id").maybeSingle();
    if (error) throw popupWriteError(error);
    if (!data) throw new PopupHttpError(404, "This option was already deleted.");
    return NextResponse.json({ ok: true, options: await listPopupOptions(key) });
  } catch (error) {
    return popupApiError(error);
  }
}

/** DELETE /api/admin/popups/:key/:id → { options } */
export async function DELETE(_request: Request, { params }: Context) {
  try {
    await requirePopupManager();
    const { key, id } = await target(params);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from(OPTION_LISTS[key].table).delete().eq("id", id);
    if (error) throw popupWriteError(error);
    return NextResponse.json({ ok: true, options: await listPopupOptions(key) });
  } catch (error) {
    return popupApiError(error);
  }
}
