import { NextResponse } from "next/server";
import { adminApiError } from "@/lib/admin-api";
import { readJsonObject } from "@/lib/http";
import { requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listQuickReplies, saveQuickReplies } from "@/features/loopboard/tags-server";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** B6: replace one quick-reply list. Only loopboard.tags.manage (admin, super admin); the database checks again. */
export async function PUT(request: Request) {
  try {
    await requireStaffPermission("loopboard.tags.manage");
    const client = await createSupabaseServerClient();
    await saveQuickReplies(client, await readJsonObject(request));
    return NextResponse.json({ ok: true, lists: await listQuickReplies(client) }, { headers: NO_STORE });
  } catch (error) {
    return adminApiError(error, "Unable to save the quick replies.");
  }
}
