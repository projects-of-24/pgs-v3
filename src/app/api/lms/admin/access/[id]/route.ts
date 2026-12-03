import { adminAction } from "@/features/lms/lms-admin-api";
import { requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

/** DELETE /api/lms/admin/access/:id { reason } — remove access that was given here. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return adminAction("lms-admin-access", async (supabase) => {
    const id = requireUuidParam((await params).id);
    await callRpc(supabase, "lms_admin_access_remove", { p_enrolment: id, p_reason: stringField(await readBody(request, 2_000), "reason") });
  });
}
