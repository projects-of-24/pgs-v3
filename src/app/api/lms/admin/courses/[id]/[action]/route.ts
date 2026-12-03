import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

/**
 * POST /api/lms/admin/courses/:id/archive { reason }
 * POST /api/lms/admin/courses/:id/restore → { status }
 * GET  /api/lms/admin/courses/:id/learning?q= → { learning } (Course management → Details)
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  return adminAction("lms-admin-courses", async (supabase) => {
    const { id: rawId, action } = await params;
    const id = requireUuidParam(rawId);
    if (action === "archive") {
      const reason = stringField(await readBody(request, 2_000), "reason");
      await callRpc(supabase, "lms_admin_course_archive", { p_course: id, p_reason: reason });
      return { status: "archived" };
    }
    if (action === "restore") {
      return { status: await callRpc<string>(supabase, "lms_admin_course_restore", { p_course: id }) };
    }
    throw new LmsHttpError(404, "Not found.");
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  return adminAction("lms-admin-courses", async (supabase) => {
    const { id: rawId, action } = await params;
    const id = requireUuidParam(rawId);
    if (action !== "learning") throw new LmsHttpError(404, "Not found.");
    const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
    return { learning: await callRpc(supabase, "lms_admin_course_learning", { p_course: id, p_q: q || null }) };
  });
}
