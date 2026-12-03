import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu } from "@/features/lms/lms-server";
import { cleanLevelDescription, listLmsLevels } from "@/features/lms/lms-setup-data";
import { cleanLmsName } from "@/features/lms/lms-template";

/** GET /api/lms/admin/levels — levels live on the Categories page (Levels tab). */
export async function GET() {
  try {
    await requireLmsMenu("lms-admin-categories");
    return NextResponse.json({ ok: true, levels: await listLmsLevels() });
  } catch (error) {
    return lmsApiError(error);
  }
}

/** POST /api/lms/admin/levels { name, description? } */
export async function POST(request: Request) {
  try {
    await requireLmsMenu("lms-admin-categories");
    const input = await readJsonObject(request, 4_000);
    const name = cleanLmsName(input.name, "level");
    if (!name.ok) throw new LmsHttpError(422, name.error, { name: name.error });
    const description = cleanLevelDescription(input.description);
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("lms_level_create", { p_name: name.name, p_description: description });
    if (error) throw lmsDatabaseError(error);
    return NextResponse.json({ ok: true, id: data, levels: await listLmsLevels() }, { status: 201 });
  } catch (error) {
    return lmsApiError(error);
  }
}
