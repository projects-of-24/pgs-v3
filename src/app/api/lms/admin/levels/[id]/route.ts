import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { cleanLevelDescription, listLmsLevels } from "@/features/lms/lms-setup-data";
import { cleanLmsName } from "@/features/lms/lms-template";

type Context = { params: Promise<{ id: string }> };

/** PATCH /api/lms/admin/levels/:id { name, description? } */
export async function PATCH(request: Request, { params }: Context) {
  try {
    await requireLmsMenu("lms-admin-categories");
    const id = requireUuidParam((await params).id);
    const input = await readJsonObject(request, 4_000);
    const name = cleanLmsName(input.name, "level");
    if (!name.ok) throw new LmsHttpError(422, name.error, { name: name.error });
    const description = cleanLevelDescription(input.description);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("lms_level_update", { p_id: id, p_name: name.name, p_description: description });
    if (error) throw lmsDatabaseError(error);
    return NextResponse.json({ ok: true, levels: await listLmsLevels() });
  } catch (error) {
    return lmsApiError(error);
  }
}
