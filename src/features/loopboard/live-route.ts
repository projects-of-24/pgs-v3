import { NextResponse } from "next/server";
import { recordPrivilegedReadAuditEvent } from "@/lib/audit";
import { jsonError, readJsonObject } from "@/lib/http";
import { WorkspaceAccessError } from "@/lib/premium-workspace";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { liveFileLink, loadLiveBoard, runLiveAction, type FellowLevel, type LiveResult, type LiveRole } from "./live-server";

/** Who is acting, resolved on the server from the session (never from the request body). */
export type LiveActor = {
  role: LiveRole;
  studentId: string;
  userId: string;
  canWrite: boolean;
  /** R2b: set only for a fellow mentor working through an approved Loopboard grant. */
  fellow?: FellowLevel;
};

const NO_STORE = { "Cache-Control": "private, no-store" };

function reply(result: LiveResult) {
  if (result.ok) {
    return NextResponse.json(
      { ok: true, board: result.board, ...(result.note ? { note: result.note } : {}), ...(result.waiting ? { waiting: result.waiting } : {}) },
      { headers: NO_STORE }
    );
  }
  return NextResponse.json({ ok: false, message: result.message, board: result.board }, { status: result.status, headers: NO_STORE });
}

function accessError(error: unknown) {
  if (error instanceof WorkspaceAccessError) return jsonError(error.message, error.status);
  return jsonError("Loopboard is unavailable.", 400);
}

export async function liveGet(request: Request, resolve: () => Promise<LiveActor>) {
  try {
    const actor = await resolve();
    const client = await createSupabaseServerClient();
    const params = new URL(request.url).searchParams;
    if (params.has("version")) {
      // LB-5 smart refresh: one small fingerprint query; the board reloads only when it changes.
      const { data, error } = await client.rpc("loopboard_board_version", { target_student: actor.studentId });
      if (error || typeof data !== "string") return jsonError("Loopboard is unavailable.", 404);
      return NextResponse.json({ ok: true, version: data }, { headers: NO_STORE });
    }
    if (params.has("candidates")) {
      // R2b: colleagues the board's manager may ask to help (names only). The database refuses anyone else.
      const { data, error } = await client.rpc("loopboard_access_candidates", { target_student: actor.studentId });
      if (error) return jsonError("Not found.", 404);
      const people = ((data ?? []) as Array<{ user_id: string; person: string }>).map((p) => ({ id: p.user_id, name: p.person }));
      return NextResponse.json({ ok: true, people }, { headers: NO_STORE });
    }
    if (params.has("mentionable")) {
      // R3: names the signed-in person may @mention here (staff also learn who can't see the board yet).
      const { data, error } = await client.rpc("loopboard_mentionable", { target_student: actor.studentId });
      if (error) return jsonError("Not found.", 404);
      const people = ((data ?? []) as Array<{ user_id: string; person: string; can_see: boolean }>).map((p) => ({ id: p.user_id, name: p.person, canSee: p.can_see }));
      return NextResponse.json({ ok: true, people }, { headers: NO_STORE });
    }
    const file = params.get("file");
    if (file !== null) {
      // Redirect to a 5-minute signed Storage link: large files never pass through Vercel.
      const found = await liveFileLink(client, actor.studentId, file);
      if (!found) return jsonError("File not available.", 404);
      await recordPrivilegedReadAuditEvent(request, {
        eventType: "document.accessed",
        sourceSubsystem: "documents",
        targetType: "student_document",
        targetId: found.documentId,
        metadata: { route: "loopboard", delivery: "redirect" }
      });
      return NextResponse.redirect(found.url, {
        status: 302,
        headers: { ...NO_STORE, "Referrer-Policy": "no-referrer" }
      });
    }
    return NextResponse.json({ ok: true, board: await loadLiveBoard(client, actor.studentId, actor.fellow), role: actor.role }, { headers: NO_STORE });
  } catch (error) {
    return accessError(error);
  }
}

export async function livePost(request: Request, resolve: () => Promise<LiveActor>) {
  try {
    const actor = await resolve();
    if (!actor.canWrite) return jsonError("Read-only view.", 403);
    const client = await createSupabaseServerClient();
    const ctx = { role: actor.role, studentId: actor.studentId, userId: actor.userId, fellow: actor.fellow };
    // Files never pass through this route: the browser uploads straight to Storage
    // (Phase 4D upload-session → signed upload → finalize), so Vercel's 4.5 MB body cap doesn't apply.
    return reply(await runLiveAction(client, ctx, await readJsonObject(request)));
  } catch (error) {
    return accessError(error);
  }
}
