import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ kind: string; id: string }> };

/**
 * POST /api/lms/admin/people/:kind/:id { support_id }   — pick the support person ("" = Super Admin)
 * POST /api/lms/admin/people/:kind/:id { lock, on }     — turn a lock on or off
 * :kind is teacher or student. Only Super Admin may change; the database checks that too.
 */
export async function POST(request: Request, { params }: Context) {
  const { kind, id: rawId } = await params;
  if (kind !== "teacher" && kind !== "student") return new Response("Not found.", { status: 404 });
  return adminAction(kind === "teacher" ? "lms-admin-creators" : "lms-admin-learners", async (supabase) => {
    const id = requireUuidParam(rawId);
    const input = await readBody(request, 2_000);
    if ("support_id" in input) {
      const support = stringField(input, "support_id");
      await callRpc(supabase, "lms_admin_person_set_support", { p_user: id, p_kind: kind, p_support: support ? requireUuidParam(support) : null });
    } else if ("lock" in input) {
      if (typeof input.on !== "boolean") throw new LmsHttpError(422, "Check what you sent.");
      await callRpc(supabase, "lms_admin_person_set_lock", { p_user: id, p_kind: kind, p_lock: stringField(input, "lock"), p_on: input.on });
    } else {
      throw new LmsHttpError(422, "Check what you sent.");
    }
  });
}
