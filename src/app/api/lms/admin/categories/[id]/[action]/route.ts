import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { listLmsCategories } from "@/features/lms/lms-setup-data";
import { cleanLmsName } from "@/features/lms/lms-template";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * PUT /api/lms/admin/categories/:id/name   { name }
 * PUT /api/lms/admin/categories/:id/move   { direction: "up" | "down" }
 * PUT /api/lms/admin/categories/:id/hidden { hidden: boolean }
 */
export async function PUT(request: Request, { params }: Context) {
  try {
    await requireLmsMenu("lms-admin-categories");
    const { id: rawId, action } = await params;
    const id = requireUuidParam(rawId);
    const input = await readJsonObject(request, 4_000);
    const supabase = await createSupabaseServerClient();
    let result;
    if (action === "name") {
      const name = cleanLmsName(input.name, "category");
      if (!name.ok) throw new LmsHttpError(422, name.error, { name: name.error });
      result = await supabase.rpc("lms_category_rename", { p_id: id, p_name: name.name });
    } else if (action === "move") {
      if (input.direction !== "up" && input.direction !== "down") throw new LmsHttpError(422, "Move up or down.");
      result = await supabase.rpc("lms_category_move", { p_id: id, p_direction: input.direction });
    } else if (action === "hidden") {
      if (typeof input.hidden !== "boolean") throw new LmsHttpError(422, "Say whether to hide or show it.");
      result = await supabase.rpc("lms_category_set_hidden", { p_id: id, p_hidden: input.hidden });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
    if (result.error) throw lmsDatabaseError(result.error);
    return NextResponse.json({ ok: true, categories: await listLmsCategories() });
  } catch (error) {
    return lmsApiError(error);
  }
}
