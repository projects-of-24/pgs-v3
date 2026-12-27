import { NextResponse } from "next/server";
import { jsonError, readJsonObject } from "@/lib/http";
import { WorkspaceAccessError } from "@/lib/premium-workspace";
import { consumeRateLimit } from "@/lib/server-security";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { liveFile, loadLiveBoard, runLiveAction, runLiveUpload, type LiveResult, type LiveRole } from "./live-server";

/** Who is acting, resolved on the server from the session (never from the request body). */
export type LiveActor = { role: LiveRole; studentId: string; userId: string; canWrite: boolean };

const NO_STORE = { "Cache-Control": "private, no-store" };

function reply(result: LiveResult) {
  if (result.ok) return NextResponse.json({ ok: true, board: result.board }, { headers: NO_STORE });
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
    const file = params.get("file");
    if (file !== null) {
      const found = await liveFile(client, actor.studentId, file);
      if (!found) return jsonError("File not available.", 404);
      return new NextResponse(found.body, {
        headers: {
          ...NO_STORE,
          "Content-Type": found.mime,
          "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.name)}`,
          "X-Content-Type-Options": "nosniff"
        }
      });
    }
    return NextResponse.json({ ok: true, board: await loadLiveBoard(client, actor.studentId), role: actor.role }, { headers: NO_STORE });
  } catch (error) {
    return accessError(error);
  }
}

export async function livePost(request: Request, resolve: () => Promise<LiveActor>) {
  try {
    const actor = await resolve();
    if (!actor.canWrite) return jsonError("Read-only view.", 403);
    const client = await createSupabaseServerClient();
    const ctx = { role: actor.role, studentId: actor.studentId, userId: actor.userId };
    if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      if (actor.role !== "student") return jsonError("Only the student uploads documents.", 403);
      const limit = await consumeRateLimit(request, "upload.document", actor.userId);
      if (!limit.allowed) return jsonError(limit.configured ? "Too many uploads. Please wait and try again." : "Uploads are unavailable right now.", limit.configured ? 429 : 503);
      return reply(await runLiveUpload(client, ctx, await request.formData()));
    }
    return reply(await runLiveAction(client, ctx, await readJsonObject(request)));
  } catch (error) {
    return accessError(error);
  }
}
