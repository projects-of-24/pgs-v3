import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { listLmsLevels } from "@/features/lms/lms-setup-data";

type Context = { params: Promise<{ id: string }> };

/** PUT /api/lms/admin/levels/:id/move { direction: "up" | "down" } */
export async function PUT(request: Request, { params }: Context) {
  try {
    await requireLmsMenu("lms-admin-categories");
    const id = requireUuidParam((await params).id);
    const input = await readJsonObject(request, 1_000);
    if (input.direction !== "up" && input.direction !== "down") throw new LmsHttpError(422, "Move up or down.");
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("lms_level_move", { p_id: id, p_direction: input.direction });
    if (error) throw lmsDatabaseError(error);
    return NextResponse.json({ ok: true, levels: await listLmsLevels() });
  } catch (error) {
    return lmsApiError(error);
  }
}
