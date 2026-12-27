/**
 * LB-4 Loopboard live data (server only).
 *
 * Reads the real board through the signed-in user's Supabase client (RLS), and
 * turns it into the same `Board` shape the lab UI already renders. Every write
 * goes through the LB-3 database rules (move RPC, task document slot, document
 * flow triggers); nothing here trusts the browser for student id, role or column.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  documentFilenameMatchesMime,
  isAcceptedDocumentMime,
  MAX_STUDENT_DOCUMENT_BYTES,
  safeDisplayFilename,
  STUDENT_DOCUMENT_BUCKET
} from "@/lib/document-access";
import { cleanWorkspaceText } from "@/lib/premium-workspace";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/server-security";
import {
  CARD_ACCENTS,
  COLUMN_KEYS,
  COLUMN_TITLES,
  type Board,
  type Card,
  type CardAccent,
  type Column,
  type ColumnKey,
  type DocStatus,
  type DocVersion,
  type TimelineEntry
} from "./rules";

export type LiveRole = "student" | "mentor";
export type LiveResult = { ok: true; board: Board } | { ok: false; status: number; message: string; board?: Board };

type ColumnRow = { id: string; key: string; title: string; sort_order: number; student_can_drop: boolean };
type TaskRow = {
  id: string; column_id: string; title: string; details: string; sort_order: number; accent: string;
  document_requirement_id: string | null; created_at: string; updated_at: string;
};
type DocRow = {
  id: string; requirement_id: string; original_filename: string; mime_type: string; byte_size: number; version: number;
  qc_status: string; scan_status: string; uploaded_at: string; review_note: string | null; reviewed_at: string | null;
  superseded_at: string | null; archived_at: string | null; purged_at: string | null;
};
type CommentRow = { id: string; task_id: string; author_id: string; body: string; created_at: string };
type MoveRow = { event_id: string; task_id: string; from_key: string; to_key: string; reason: string; mover: string; moved_at: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const isColumnKey = (value: unknown): value is ColumnKey => typeof value === "string" && (COLUMN_KEYS as readonly string[]).includes(value);

/** Database error codes from LB-3 → words a student or mentor can act on. */
const DB_MESSAGES: Record<string, string> = {
  loopboard_column_locked: "Your mentor hasn't opened that column for you.",
  loopboard_not_found: "Card not found.",
  loopboard_waiting_for_review: "Your last upload is waiting for your mentor's review.",
  loopboard_reject_needs_note: "Write a note so the student knows what to change.",
  loopboard_document_exists: "This card already has documents."
};

function dbMessage(error: { message?: string } | null, fallback: string): string {
  const text = error?.message ?? "";
  const key = Object.keys(DB_MESSAGES).find((code) => text.includes(code));
  return key ? DB_MESSAGES[key] : fallback;
}

/** LOCAL ONLY: no virus scanner runs on a laptop, so local uploads are marked clean (never on a hosted project). */
export function isLocalDevDatabase(): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  try {
    return /^(localhost|127\.0\.0\.1)$/.test(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
}

function docStatus(qc: string): DocStatus {
  if (qc === "approved") return "approved";
  if (qc === "rejected") return "rejected";
  return "in_review";
}

export async function loadLiveBoard(client: SupabaseClient, studentId: string): Promise<Board> {
  const [columnsRes, tasksRes, commentsRes, movesRes] = await Promise.all([
    client.from("student_board_columns").select("id,key,title,sort_order,student_can_drop").eq("student_id", studentId).order("sort_order"),
    client.from("student_tasks").select("id,column_id,title,details,sort_order,accent,document_requirement_id,created_at,updated_at").eq("student_id", studentId).order("sort_order"),
    client.from("workspace_comments").select("id,task_id,author_id,body,created_at").eq("student_id", studentId).not("task_id", "is", null).order("created_at"),
    // LB-4b: card moves come from audit_events through a scoped reader (no actor ids).
    client.rpc("loopboard_task_moves", { target_student: studentId })
  ]);
  if (movesRes.error) logServerError("loopboard.moves.load", movesRes.error);
  const moveRows = (movesRes.data ?? []) as MoveRow[];
  const columnRows = (columnsRes.data ?? []) as ColumnRow[];
  const taskRows = (tasksRes.data ?? []) as TaskRow[];
  const commentRows = (commentsRes.data ?? []) as CommentRow[];

  const slotIds = taskRows.map((t) => t.document_requirement_id).filter(isUuid);
  const docsRes = slotIds.length
    ? await client
        .from("student_documents")
        .select("id,requirement_id,original_filename,mime_type,byte_size,version,qc_status,scan_status,uploaded_at,review_note,reviewed_at,superseded_at,archived_at,purged_at")
        .eq("student_id", studentId)
        .in("requirement_id", slotIds)
        .order("version")
    : { data: [] };
  const docRows = ((docsRes.data ?? []) as DocRow[]).filter((d) => !d.archived_at && !d.purged_at);

  const keyById = new Map<string, ColumnKey>();
  const columns: Column[] = [];
  for (const row of columnRows) {
    if (!isColumnKey(row.key)) continue;
    keyById.set(row.id, row.key);
    columns.push({ key: row.key, title: row.title, studentCanDrop: row.student_can_drop });
  }

  const cards: Card[] = [];
  for (const task of taskRows) {
    const columnKey = keyById.get(task.column_id);
    if (!columnKey) continue;
    const docs: DocVersion[] = docRows
      .filter((d) => d.requirement_id === task.document_requirement_id)
      .map((d) => ({
        id: d.id,
        version: d.version,
        fileName: d.original_filename,
        mime: d.mime_type,
        size: d.byte_size,
        uploadedAt: d.uploaded_at,
        uploadedBy: "Student",
        status: docStatus(d.qc_status),
        reviewNote: d.review_note ?? undefined,
        reviewedBy: d.reviewed_at ? "Mentor" : undefined
      }));
    const timeline: TimelineEntry[] = [
      { id: `${task.id}:created`, at: task.created_at, kind: "created", actorName: "Mentor", actorRole: "mentor", text: "Card created" }
    ];
    for (const d of docs) {
      timeline.push({ id: `${d.id}:up`, at: d.uploadedAt, kind: "upload", actorName: "Student", actorRole: "student", text: `Uploaded v${d.version} · ${d.fileName}`, versionId: d.id, status: d.status });
      const row = docRows.find((r) => r.id === d.id);
      if (row?.reviewed_at && d.status !== "in_review") {
        // The rejection note is posted to the thread by the database in the same save;
        // keep "Changes requested" directly above that note.
        const note = d.status === "rejected" ? commentRows.find((c) => c.task_id === task.id && c.body === (row.review_note ?? "").trim()) : undefined;
        const at = note && note.created_at <= row.reviewed_at ? new Date(Date.parse(note.created_at) - 1).toISOString() : row.reviewed_at;
        timeline.push({
          id: `${d.id}:review`, at, kind: "review", actorName: "Mentor", actorRole: "mentor",
          text: d.status === "approved" ? `Approved v${d.version}` : `Changes requested on v${d.version}`, status: d.status, versionId: d.id
        });
      }
    }
    for (const m of moveRows.filter((row) => row.task_id === task.id)) {
      if (!isColumnKey(m.from_key) || !isColumnKey(m.to_key)) continue;
      const route = `moved ${COLUMN_TITLES[m.from_key]} → ${COLUMN_TITLES[m.to_key]}`;
      const why = m.reason === "submitted" ? "Submitted for review · " : m.reason === "approved" ? "Approved · " : "";
      const role = m.mover === "student" ? "student" : m.mover === "mentor" ? "mentor" : "system";
      timeline.push({
        id: `${m.event_id}:move`,
        at: m.moved_at,
        kind: "move",
        actorName: role === "student" ? "Student" : role === "mentor" ? "Mentor" : "Loopboard",
        actorRole: role,
        text: `${why}${route}`
      });
    }
    for (const c of commentRows.filter((row) => row.task_id === task.id)) {
      const fromStudent = c.author_id === studentId;
      timeline.push({ id: c.id, at: c.created_at, kind: "comment", actorName: fromStudent ? "Student" : "Mentor", actorRole: fromStudent ? "student" : "mentor", text: c.body });
    }
    timeline.sort((a, b) => a.at.localeCompare(b.at));
    cards.push({
      id: task.id,
      columnKey,
      sortKey: task.sort_order,
      title: task.title,
      body: task.details,
      accent: ((CARD_ACCENTS as readonly string[]).includes(task.accent) ? task.accent : "none") as CardAccent,
      important: false,
      needsDoc: Boolean(task.document_requirement_id),
      docs,
      timeline,
      updatedAt: task.updated_at
    });
  }
  return { columns, cards };
}

async function columnId(client: SupabaseClient, studentId: string, key: unknown): Promise<string | null> {
  if (!isColumnKey(key)) return null;
  const { data } = await client.from("student_board_columns").select("id").eq("student_id", studentId).eq("key", key).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

async function taskSlot(client: SupabaseClient, studentId: string, cardId: unknown): Promise<string | null> {
  if (!isUuid(cardId)) return null;
  const { data } = await client.from("student_tasks").select("document_requirement_id").eq("id", cardId).eq("student_id", studentId).maybeSingle();
  return (data as { document_requirement_id: string | null } | null)?.document_requirement_id ?? null;
}

async function done(client: SupabaseClient, studentId: string): Promise<LiveResult> {
  return { ok: true, board: await loadLiveBoard(client, studentId) };
}

async function refused(client: SupabaseClient, studentId: string, status: number, message: string): Promise<LiveResult> {
  return { ok: false, status, message, board: await loadLiveBoard(client, studentId) };
}

/** JSON actions shared by the student and staff routes. `role` comes from the server-side actor, never the body. */
export async function runLiveAction(
  client: SupabaseClient,
  ctx: { role: LiveRole; studentId: string; userId: string },
  input: Record<string, unknown>
): Promise<LiveResult> {
  const { role, studentId, userId } = ctx;
  const action = input.action;

  if (action === "move") {
    const target = await columnId(client, studentId, input.to);
    const index = Number.isSafeInteger(input.index) && Number(input.index) >= 0 ? Number(input.index) : null;
    if (!isUuid(input.cardId) || !target) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_move_task", { target_task: input.cardId, target_column: target, target_index: index });
    if (error) return refused(client, studentId, 403, dbMessage(error, "That move isn't allowed."));
    return done(client, studentId);
  }

  if (action === "comment") {
    if (!isUuid(input.cardId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    let body: string;
    try {
      body = cleanWorkspaceText(input.body, 4000);
    } catch {
      return refused(client, studentId, 400, "Write a message first.");
    }
    const { error } = await client.from("workspace_comments").insert({
      student_id: studentId, author_id: userId, body, visibility: "student_visible", task_id: input.cardId
    });
    if (error) return refused(client, studentId, 400, "Unable to post the reply.");
    return done(client, studentId);
  }

  if (role !== "mentor") return refused(client, studentId, 403, "Only your mentor can do that.");

  if (action === "add") {
    const target = await columnId(client, studentId, "journey_map");
    if (!target) return refused(client, studentId, 404, "Board not found.");
    let title: string;
    try {
      title = cleanWorkspaceText(input.title, 255);
    } catch {
      return refused(client, studentId, 400, "Give the card a title.");
    }
    const accent = (CARD_ACCENTS as readonly string[]).includes(String(input.accent)) ? String(input.accent) : "none";
    const details = typeof input.body === "string" ? input.body.trim().slice(0, 6000) : "";
    const { data, error } = await client
      .from("student_tasks")
      .insert({ student_id: studentId, column_id: target, title, details, accent, created_by: userId, updated_by: userId })
      .select("id")
      .single();
    if (error || !data) return refused(client, studentId, 400, "Unable to add the card.");
    const id = (data as { id: string }).id;
    await client.rpc("loopboard_move_task", { target_task: id, target_column: target, target_index: null });
    if (input.needsDoc === true) {
      const marked = await client.rpc("loopboard_set_task_document", { target_task: id, wants_document: true });
      if (marked.error) return refused(client, studentId, 400, dbMessage(marked.error, "Card added, but the document slot failed."));
    }
    return done(client, studentId);
  }

  if (action === "rule") {
    if (!isColumnKey(input.column) || typeof input.studentCanDrop !== "boolean") return refused(client, studentId, 400, "Invalid column rule.");
    const { data, error } = await client
      .from("student_board_columns")
      .update({ student_can_drop: input.studentCanDrop, updated_at: new Date().toISOString() })
      .eq("student_id", studentId)
      .eq("key", input.column)
      .select("id");
    if (error || !data?.length) return refused(client, studentId, 403, "Unable to change the column rule.");
    return done(client, studentId);
  }

  if (action === "review") {
    const slot = await taskSlot(client, studentId, input.cardId);
    if (!slot || (input.decision !== "approve" && input.decision !== "reject")) return refused(client, studentId, 404, "Nothing to review on this card.");
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 2000) : "";
    const { data, error } = await client
      .from("student_documents")
      .update({
        qc_status: input.decision === "approve" ? "approved" : "rejected",
        review_note: note || null,
        reviewed_by: userId,
        reviewed_at: new Date().toISOString()
      })
      .eq("student_id", studentId)
      .eq("requirement_id", slot)
      .eq("scan_status", "clean")
      .in("qc_status", ["pending", "in_review", "in_draft"])
      .is("superseded_at", null)
      .is("archived_at", null)
      .is("purged_at", null)
      .select("id");
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to save the review."));
    if (!data?.length) return refused(client, studentId, 404, "No document is waiting for review (it may still be in the security scan).");
    return done(client, studentId);
  }

  return refused(client, studentId, 400, "Unknown action.");
}

/** Student upload: Phase 4D session → bytes → finalize. LB-3 triggers move the card. */
export async function runLiveUpload(
  client: SupabaseClient,
  ctx: { studentId: string },
  form: FormData
): Promise<LiveResult> {
  const { studentId } = ctx;
  const slot = await taskSlot(client, studentId, form.get("cardId"));
  if (!slot) return refused(client, studentId, 404, "This card doesn't take documents.");
  const file = form.get("file");
  if (!(file instanceof File)) return refused(client, studentId, 400, "Choose a file first.");
  const filename = safeDisplayFilename(file.name);
  const mime = file.type;
  if (!filename || !isAcceptedDocumentMime(mime) || !documentFilenameMatchesMime(filename, mime) || file.size < 1 || file.size > MAX_STUDENT_DOCUMENT_BYTES) {
    return refused(client, studentId, 400, "Use a PDF, JPG, PNG, DOC, or DOCX file up to 50 MB.");
  }

  const sessionRes = await client.rpc("create_document_upload_session", {
    target_requirement: slot, display_filename: filename, detected_mime: mime, declared_size: file.size
  });
  if (sessionRes.error) return refused(client, studentId, 400, dbMessage(sessionRes.error, "Unable to start the upload."));
  const session = (Array.isArray(sessionRes.data) ? sessionRes.data[0] : sessionRes.data) as { session_id: string; object_path: string } | null;
  if (!session?.session_id) return refused(client, studentId, 400, "Unable to start the upload.");

  const bytes = Buffer.from(await file.arrayBuffer());
  const admin = createSupabaseAdminClient();
  const stored = await admin.storage.from(STUDENT_DOCUMENT_BUCKET).upload(session.object_path, bytes, { contentType: mime, upsert: false });
  if (stored.error) {
    logServerError("loopboard_upload_store_failed", stored.error, {});
    await client.rpc("complete_document_upload_session_cancel", { target_session: session.session_id });
    return refused(client, studentId, 400, "Unable to store the file.");
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const finalized = await client.rpc("finalize_student_document", { target_session: session.session_id, file_sha256: sha256, detected_size: bytes.length });
  if (finalized.error || typeof finalized.data !== "string") {
    await admin.storage.from(STUDENT_DOCUMENT_BUCKET).remove([session.object_path]);
    await client.rpc("complete_document_upload_session_cancel", { target_session: session.session_id });
    return refused(client, studentId, 400, dbMessage(finalized.error, "Unable to register the document."));
  }

  if (isLocalDevDatabase()) {
    const scanned = await admin.rpc("set_document_scan_result", { target_document: finalized.data, verdict: "clean", detail_code: "local_dev_simulated" });
    if (scanned.error) logServerError("loopboard_local_scan_failed", scanned.error, {});
  }
  return done(client, studentId);
}

/**
 * A card file, streamed through our own route (same origin, so the site CSP allows
 * the PDF frame and no signed storage link reaches the browser). Only for a document
 * the caller can read through RLS AND the scanner marked clean.
 */
export async function liveFile(
  client: SupabaseClient,
  studentId: string,
  documentId: string | null
): Promise<{ body: Blob; mime: string; name: string } | null> {
  if (!isUuid(documentId)) return null;
  const { data } = await client
    .from("student_documents")
    .select("storage_path,scan_status,purged_at,mime_type,original_filename")
    .eq("id", documentId)
    .eq("student_id", studentId)
    .maybeSingle();
  const row = data as { storage_path: string; scan_status: string; purged_at: string | null; mime_type: string; original_filename: string } | null;
  if (!row || row.scan_status !== "clean" || row.purged_at || !isAcceptedDocumentMime(row.mime_type)) return null;
  const file = await createSupabaseAdminClient().storage.from(STUDENT_DOCUMENT_BUCKET).download(row.storage_path);
  if (file.error || !file.data) return null;
  return { body: file.data, mime: row.mime_type, name: row.original_filename };
}
