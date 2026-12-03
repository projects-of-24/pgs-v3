import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu } from "@/features/lms/lms-server";
import { listLmsCategories } from "@/features/lms/lms-setup-data";
import { cleanLmsName } from "@/features/lms/lms-template";

/** GET /api/lms/admin/categories — every category, hidden ones too, in student order. */
export async function GET() {
  try {
    await requireLmsMenu("lms-admin-categories");
    return NextResponse.json({ ok: true, categories: await listLmsCategories() });
  } catch (error) {
    return lmsApiError(error);
  }
}

/** POST /api/lms/admin/categories { name } — adds one at the end. */
export async function POST(request: Request) {
  try {
    await requireLmsMenu("lms-admin-categories");
    const input = await readJsonObject(request, 4_000);
    const name = cleanLmsName(input.name, "category");
    if (!name.ok) throw new LmsHttpError(422, name.error, { name: name.error });
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("lms_category_create", { p_name: name.name });
    if (error) throw lmsDatabaseError(error);
    return NextResponse.json({ ok: true, id: data, categories: await listLmsCategories() }, { status: 201 });
  } catch (error) {
    return lmsApiError(error);
  }
}
