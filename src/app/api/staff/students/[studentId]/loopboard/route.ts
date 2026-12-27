import { validUuid } from "@/lib/http";
import { requirePremiumActor, WorkspaceAccessError } from "@/lib/premium-workspace";
import { liveGet, livePost, type LiveActor } from "@/features/loopboard/live-route";

type Context = { params: Promise<{ studentId: string }> };

/** LB-4: a mentor (assigned) or manage_all staff runs one student's Loopboard. */
function staffActor(params: Context["params"]) {
  return async (): Promise<LiveActor> => {
    const { studentId } = await params;
    if (!validUuid(studentId)) throw new WorkspaceAccessError(403, "Staff access is required.");
    const actor = await requirePremiumActor(studentId, "manage");
    if (actor.kind === "student") throw new WorkspaceAccessError(403, "Staff access is required.");
    return { role: "mentor", studentId: actor.studentId, userId: actor.user.id, canWrite: true };
  };
}

export function GET(request: Request, route: Context) {
  return liveGet(request, staffActor(route.params));
}

export function POST(request: Request, route: Context) {
  return livePost(request, staffActor(route.params));
}
