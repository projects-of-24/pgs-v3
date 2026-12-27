import { requirePremiumActor } from "@/lib/premium-workspace";
import { liveGet, livePost, type LiveActor } from "@/features/loopboard/live-route";

/** LB-4: the signed-in Premium student's own Loopboard. Staff "View as Student" reads only. */
async function studentActor(): Promise<LiveActor> {
  const actor = await requirePremiumActor();
  return { role: "student", studentId: actor.studentId, userId: actor.user.id, canWrite: actor.kind === "student" };
}

export function GET(request: Request) {
  return liveGet(request, studentActor);
}

export function POST(request: Request) {
  return livePost(request, studentActor);
}
