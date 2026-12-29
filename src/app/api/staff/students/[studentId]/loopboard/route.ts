import { validUuid } from "@/lib/http";
import { requirePremiumActor, WorkspaceAccessError } from "@/lib/premium-workspace";
import { can, getStaffContext } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { liveGet, livePost, type LiveActor } from "@/features/loopboard/live-route";

type Context = { params: Promise<{ studentId: string }> };

/**
 * LB-4: a mentor (assigned) or manage_all staff runs one student's Loopboard.
 * R2b: otherwise a fellow mentor with an approved, unexpired Loopboard grant may open it:
 * view = read only, edit = cards, checklist, comments, moves, drafts, templates (D1).
 * Anyone else gets the same answer as for a board that doesn't exist.
 */
function staffActor(params: Context["params"]) {
  return async (): Promise<LiveActor> => {
    const { studentId } = await params;
    if (!validUuid(studentId)) throw new WorkspaceAccessError(403, "Staff access is required.");
    try {
      const actor = await requirePremiumActor(studentId, "manage");
      if (actor.kind === "student") throw new WorkspaceAccessError(403, "Staff access is required.");
      return { role: "mentor", studentId: actor.studentId, userId: actor.user.id, canWrite: true };
    } catch (error) {
      if (!(error instanceof WorkspaceAccessError)) throw error;
      const staff = await getStaffContext();
      if (!staff || !can(staff, "student_workspace.read")) throw error;
      const client = await createSupabaseServerClient();
      const { data } = await client.rpc("loopboard_shared_with_me");
      const grant = ((data ?? []) as Array<{ student_id: string; level: string }>).find((g) => g.student_id === studentId);
      if (!grant || (grant.level !== "view" && grant.level !== "edit")) throw error;
      return { role: "mentor", studentId, userId: staff.user.id, canWrite: grant.level === "edit", fellow: grant.level };
    }
  };
}

export function GET(request: Request, route: Context) {
  return liveGet(request, staffActor(route.params));
}

export function POST(request: Request, route: Context) {
  return livePost(request, staffActor(route.params));
}
