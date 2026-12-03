import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

/**
 * POST /api/lms/admin/reviews/:id/claim
 * POST /api/lms/admin/reviews/:id/approve  { note? }  → publishes the version
 * POST /api/lms/admin/reviews/:id/changes  { note }   → back to the creator with the note
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  return adminAction("lms-admin-review", async (supabase) => {
    const { id: rawId, action } = await params;
    const id = requireUuidParam(rawId);
    if (action === "claim") {
      await callRpc(supabase, "lms_review_claim", { p_review: id });
      return;
    }
    const note = stringField(await readBody(request, 6_000), "note");
    if (action === "approve") {
      await callRpc(supabase, "lms_review_approve", { p_review: id, p_note: note || null });
      return;
    }
    if (action === "changes") {
      await callRpc(supabase, "lms_review_request_changes", { p_review: id, p_note: note });
      return;
    }
    throw new LmsHttpError(404, "Not found.");
  });
}
