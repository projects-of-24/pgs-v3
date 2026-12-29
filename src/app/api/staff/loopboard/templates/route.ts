import { NextResponse } from "next/server";
import { adminApiError } from "@/lib/admin-api";
import { readJsonObject } from "@/lib/http";
import { requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listTemplates, runTemplateAction } from "@/features/loopboard/templates-server";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** B2: Loopboard card templates. Only loopboard.templates.manage (super admin) may change them. */
export async function POST(request: Request) {
  try {
    const context = await requireStaffPermission("loopboard.templates.manage");
    const client = await createSupabaseServerClient();
    await runTemplateAction(client, context.user.id, await readJsonObject(request));
    return NextResponse.json({ ok: true, templates: await listTemplates(client) }, { headers: NO_STORE });
  } catch (error) {
    return adminApiError(error, "Unable to save the template.");
  }
}
