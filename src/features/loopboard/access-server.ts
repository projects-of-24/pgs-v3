import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * R2b / R4 (2026-12-29): the super admin queue for Loopboard fellow access.
 * Reads and decisions go through security-definer functions that check loopboard.access.approve
 * themselves; this file only shapes rows and validates input.
 */
export type QueueRow = {
  grantId: string;
  studentId: string;
  studentName: string;
  person: string;
  level: "view" | "edit";
  days: number;
  status: "requested" | "active";
  reason: string;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string | null;
};

type Raw = {
  grant_id: string; student_id: string; student_name: string; person: string; level: string; days: number;
  status: string; reason: string; requested_by_name: string; requested_at: string; expires_at: string | null;
};

export class AccessQueueError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listAccessQueue(client: SupabaseClient): Promise<QueueRow[]> {
  const { data, error } = await client.rpc("loopboard_access_queue");
  if (error) throw new AccessQueueError(404, "Not found.");
  return ((data ?? []) as Raw[])
    .filter((r) => (r.level === "view" || r.level === "edit") && (r.status === "requested" || r.status === "active"))
    .map((r) => ({
      grantId: r.grant_id,
      studentId: r.student_id,
      studentName: r.student_name,
      person: r.person,
      level: r.level as QueueRow["level"],
      days: r.days,
      status: r.status as QueueRow["status"],
      reason: r.reason,
      requestedBy: r.requested_by_name,
      requestedAt: r.requested_at,
      expiresAt: r.expires_at
    }));
}

/** approve (may lower level / days, never raise) · decline · revoke. Returns a short note for the page. */
export async function runAccessAction(client: SupabaseClient, input: Record<string, unknown>): Promise<string> {
  const grantId = input.grantId;
  if (typeof grantId !== "string" || !UUID.test(grantId)) throw new AccessQueueError(404, "Request not found.");
  if (input.action === "approve" || input.action === "decline") {
    const approve = input.action === "approve";
    const level = input.level === "view" || input.level === "edit" ? input.level : null;
    const days = input.days === undefined || input.days === null ? null : Number(input.days);
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 90)) throw new AccessQueueError(400, "Days must be 1 to 90.");
    const { error } = await client.rpc("loopboard_decide_access", {
      target_grant: grantId, approve, target_level: approve ? level : null, target_days: approve ? days : null
    });
    if (error) throw new AccessQueueError(404, "This request was already decided or withdrawn.");
    return approve ? "Approved. They can open the board now." : "Declined. The mentor who asked has been told.";
  }
  if (input.action === "revoke") {
    const { error } = await client.rpc("loopboard_revoke_access", { target_grant: grantId });
    if (error) throw new AccessQueueError(404, "This access already ended.");
    return "Access removed.";
  }
  throw new AccessQueueError(400, "Unknown action.");
}
