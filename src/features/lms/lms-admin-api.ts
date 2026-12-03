import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LmsNavKey } from "@/features/lms/lms-menus";
import { lmsApiError, requireLmsMenu } from "@/features/lms/lms-server";

/** Shared shape of the LMS (Admin) write APIs: check the tick, run the database function, answer. */
export async function adminAction(menu: LmsNavKey, run: (supabase: SupabaseClient) => Promise<Record<string, unknown> | void>, status = 200) {
  try {
    await requireLmsMenu(menu);
    const supabase = await createSupabaseServerClient();
    const extra = (await run(supabase)) ?? {};
    return NextResponse.json({ ok: true, ...extra }, { status });
  } catch (error) {
    return lmsApiError(error);
  }
}
