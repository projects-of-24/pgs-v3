import { NextResponse } from "next/server";
import { adminApiError } from "@/lib/admin-api";
import { jsonError, readJsonObject } from "@/lib/http";
import { requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AccessQueueError, listAccessQueue, runAccessAction } from "@/features/loopboard/access-server";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** R4: approve, decline or revoke Loopboard fellow access. Only loopboard.access.approve (super admin). */
export async function POST(request: Request) {
  try {
    await requireStaffPermission("loopboard.access.approve");
    const client = await createSupabaseServerClient();
    let note: string;
    try {
      note = await runAccessAction(client, await readJsonObject(request));
    } catch (error) {
      if (!(error instanceof AccessQueueError)) throw error;
      return NextResponse.json(
        { ok: false, message: error.message, rows: await listAccessQueue(client) },
        { status: error.status, headers: NO_STORE }
      );
    }
    return NextResponse.json({ ok: true, note, rows: await listAccessQueue(client) }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AccessQueueError) return jsonError(error.message, error.status);
    return adminApiError(error, "Unable to save the decision.");
  }
}
