/**
 * LB-4 Loopboard live data (server only).
 *
 * Reads the real board through the signed-in user's Supabase client (RLS), and
 * turns it into the same `Board` shape the lab UI already renders. Every write
 * goes through the LB-3 database rules (move RPC, task document slot, document
 * flow triggers); nothing here trusts the browser for student id, role or column.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isAcceptedDocumentMime,
  STUDENT_DOCUMENT_BUCKET,
  STUDENT_DOCUMENT_SIGNED_URL_SECONDS
} from "@/lib/document-access";
import { cleanWorkspaceText } from "@/lib/premium-workspace";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/server-security";
import {
  CARD_ACCENTS,
  COLUMN_KEYS,
  COLUMN_TITLES,
  MAX_CARD_TAGS,
  MAX_PLAN_LENGTH,
  TAG_COLORS,
  type AccessPerson,
  type Board,
  type Card,
  type CardAccent,
  type Column,
  type ColumnKey,
  type DocStatus,
  type DocVersion,
  type QuickReplies,
  type Tag,
  type TagColor,
  type TimelineEntry
} from "./rules";

export type LiveRole = "student" | "mentor";
/** R2b: a fellow mentor's grant level; absent for the student, the assigned mentor and manage_all staff. */
export type FellowLevel = "view" | "edit";
export type LiveResult =
  | { ok: true; board: Board; note?: string; waiting?: Array<{ id: string; name: string }> }
  | { ok: false; status: number; message: string; board?: Board };

type ColumnRow = { id: string; key: string; title: string; sort_order: number; student_can_drop: boolean };
type TaskRow = {
  id: string; column_id: string; title: string; details: string; sort_order: number; accent: string;
  document_requirement_id: string | null; created_at: string; updated_at: string; status: string; created_by: string;
  prerequisite_task_id: string | null;
  plan_when: string | null;
  plan_where: string | null;
};
type DocRow = {
  id: string; requirement_id: string; original_filename: string; mime_type: string; byte_size: number; version: number;
  qc_status: string; scan_status: string; uploaded_at: string; review_note: string | null; reviewed_at: string | null;
  superseded_at: string | null; archived_at: string | null; purged_at: string | null;
};
type CommentRow = { id: string; task_id: string; author_id: string; body: string; created_at: string; visibility: string };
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
  loopboard_document_exists: "This card already has documents.",
  loopboard_checklist_full: "This card already has 30 checklist items.",
  loopboard_card_not_live: "Publish or accept this card first.",
  loopboard_suggestions_full: "You already have 5 suggestions waiting for your mentor.",
  loopboard_bad_suggestion: "Give your suggestion a short title.",
  loopboard_status_change: "That change isn't allowed.",
  loopboard_template_full: "A template holds at most 40 cards.",
  loopboard_bad_access_request: "Pick a person, view or edit, 1 to 90 days, and give a short reason.",
  loopboard_bad_grantee: "That person can't be given access to this board.",
  loopboard_access_exists: "That person already has access or a request waiting.",
  loopboard_too_many_mentions: "Mention at most 10 people in one message.",
  loopboard_too_many_card_tags: "A card can have at most 6 tags.",
  loopboard_tag_invalid: "That tag isn't available any more.",
  loopboard_tags_forbidden: "You can't change the tags on this card.",
  loopboard_prerequisite_open: "This card is locked until the card it waits on is in Completed.",
  loopboard_prerequisite_invalid: "Pick another live card on this board.",
  loopboard_prerequisite_loop: "That would make two cards wait for each other.",
  loopboard_plan_student_only: "Only the student writes their plan.",
  loopboard_plan_invalid: "Keep each part of the plan to one line of 120 characters or fewer."
};

function dbMessage(error: { message?: string } | null, fallback: string): string {
  const text = error?.message ?? "";
  const key = Object.keys(DB_MESSAGES).find((code) => text.includes(code));
  return key ? DB_MESSAGES[key] : fallback;
}

/**
 * No virus scanner runs on a laptop or on the separate Loopboard preview database, so there a new
 * card file is marked clean (Phase 4D lab stand-in). Allowed only on:
 *  - local dev against a localhost Supabase, or
 *  - a non-production Vercel deploy whose Supabase is exactly the project named in
 *    PGS_LOOPBOARD_PREVIEW_REF (set only as a branch-scoped Preview env var).
 * Never on production, never on any other project.
 */
export function canSimulateScan(): boolean {
  let host = "";
  try {
    host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
  } catch {
    return false;
  }
  if (process.env.NODE_ENV === "development" && /^(localhost|127\.0\.0\.1)$/.test(host)) return true;
  const ref = process.env.PGS_LOOPBOARD_PREVIEW_REF ?? "";
  return (
    process.env.VERCEL_ENV === "preview" &&
    /^[a-z0-9]{20}$/.test(ref) &&
    host === `${ref}.supabase.co`
  );
}

function docStatus(qc: string): DocStatus {
  if (qc === "approved") return "approved";
  if (qc === "rejected") return "rejected";
  return "in_review";
}

type PeopleRow = {
  grant_id: string; person: string; level: string; status: string; expires_at: string | null;
  requested_by_name: string | null; reason: string | null;
};
type FellowDocRow = {
  requirement_id: string; version: number; qc_status: string; scan_status: string;
  uploaded_at: string; reviewed_at: string | null; superseded_at: string | null;
};

/** R2b (D2): a fellow reads card document progress through a reader that never returns names or paths. */
async function fellowDocRows(client: SupabaseClient, studentId: string): Promise<DocRow[]> {
  const { data, error } = await client.rpc("loopboard_card_documents", { target_student: studentId });
  if (error) logServerError("loopboard.fellow_docs.load", error);
  return ((data ?? []) as FellowDocRow[]).map((d) => ({
    id: `${d.requirement_id}:v${d.version}`,
    requirement_id: d.requirement_id,
    original_filename: `Version ${d.version}`,
    mime_type: "",
    byte_size: 0,
    version: d.version,
    qc_status: d.qc_status,
    scan_status: d.scan_status,
    uploaded_at: d.uploaded_at,
    review_note: null,
    reviewed_at: d.reviewed_at,
    superseded_at: d.superseded_at,
    archived_at: null,
    purged_at: null
  }));
}

export async function loadLiveBoard(client: SupabaseClient, studentId: string, fellow?: FellowLevel): Promise<Board> {
  const [columnsRes, tasksRes, commentsRes, movesRes, checksRes, peopleRes, mentionsRes, tagsRes, cardTagsRes, snippetsRes] = await Promise.all([
    client.from("student_board_columns").select("id,key,title,sort_order,student_can_drop").eq("student_id", studentId).order("sort_order"),
    client.from("student_tasks").select("id,column_id,title,details,sort_order,accent,document_requirement_id,created_at,updated_at,status,created_by,prerequisite_task_id,plan_when,plan_where").eq("student_id", studentId).order("sort_order"),
    client.from("workspace_comments").select("id,task_id,author_id,body,created_at,visibility").eq("student_id", studentId).not("task_id", "is", null).order("created_at"),
    // LB-4b: card moves come from audit_events through a scoped reader (no actor ids).
    client.rpc("loopboard_task_moves", { target_student: studentId }),
    // B1: checklist lines inside cards (RLS: same readers as the board)
    client.from("student_task_checklist_items").select("id,task_id,body,done").eq("student_id", studentId).order("sort_order").order("created_at"),
    // R2b: who else can see this board (D4: names, level and date only for the student and fellows)
    client.rpc("loopboard_access_people", { target_student: studentId }),
    // R3: names mentioned in card comments (RLS: only on comments this reader can read)
    client.from("loopboard_comment_mentions").select("comment_id,person").eq("student_id", studentId),
    // B5: the shared tag list and this board's card tags (RLS: card tags follow the card)
    client.from("loopboard_tags").select("id,name,color,active,sort_order").order("sort_order").order("name"),
    client.from("loopboard_task_tags").select("task_id,tag_id").eq("student_id", studentId),
    // B6: quick replies (RLS: the student reads only the student list)
    client.from("loopboard_snippets").select("kind,body,sort_order").order("sort_order")
  ]);
  if (snippetsRes.error) logServerError("loopboard.snippets.load", snippetsRes.error);
  const snippetRows = (snippetsRes.data ?? []) as Array<{ kind: string; body: string }>;
  const quickReplies: QuickReplies = {
    staff: snippetRows.filter((r) => r.kind === "reply_staff").map((r) => r.body),
    student: snippetRows.filter((r) => r.kind === "reply_student").map((r) => r.body),
    helper: snippetRows.filter((r) => r.kind === "helper").map((r) => r.body),
    planWhen: snippetRows.filter((r) => r.kind === "plan_when").map((r) => r.body),
    planWhere: snippetRows.filter((r) => r.kind === "plan_where").map((r) => r.body)
  };
  if (tagsRes.error) logServerError("loopboard.tags.load", tagsRes.error);
  if (cardTagsRes.error) logServerError("loopboard.card_tags.load", cardTagsRes.error);
  const tagRows = ((tagsRes.data ?? []) as Array<{ id: string; name: string; color: string; active: boolean }>)
    .filter((t) => (TAG_COLORS as readonly string[]).includes(t.color));
  const tagOrder = new Map(tagRows.map((t, i) => [t.id, i]));
  const tagsByTask = new Map<string, string[]>();
  for (const r of (cardTagsRes.data ?? []) as Array<{ task_id: string; tag_id: string }>) {
    if (!tagOrder.has(r.tag_id)) continue;
    tagsByTask.set(r.task_id, [...(tagsByTask.get(r.task_id) ?? []), r.tag_id]);
  }
  for (const list of tagsByTask.values()) list.sort((a, b) => (tagOrder.get(a) ?? 0) - (tagOrder.get(b) ?? 0));
  // Send active tags plus any archived tag that is still on a card here.
  const usedTags = new Set([...tagsByTask.values()].flat());
  const tags: Tag[] = tagRows
    .filter((t) => t.active || usedTags.has(t.id))
    .map((t) => ({ id: t.id, name: t.name, color: t.color as TagColor, active: t.active }));
  if (mentionsRes.error) logServerError("loopboard.mentions.load", mentionsRes.error);
  const mentionsByComment = new Map<string, string[]>();
  for (const m of (mentionsRes.data ?? []) as Array<{ comment_id: string; person: string }>) {
    mentionsByComment.set(m.comment_id, [...(mentionsByComment.get(m.comment_id) ?? []), m.person]);
  }
  if (peopleRes.error) logServerError("loopboard.people.load", peopleRes.error);
  const people: AccessPerson[] = ((peopleRes.data ?? []) as PeopleRow[])
    .filter((r) => (r.level === "view" || r.level === "edit") && (r.status === "active" || r.status === "requested"))
    .map((r) => ({
      grantId: r.grant_id,
      person: r.person,
      level: r.level as AccessPerson["level"],
      status: r.status as AccessPerson["status"],
      expiresAt: r.expires_at,
      ...(r.requested_by_name ? { requestedBy: r.requested_by_name } : {}),
      ...(r.reason ? { reason: r.reason } : {})
    }));
  if (checksRes.error) logServerError("loopboard.checklist.load", checksRes.error);
  const checkRows = (checksRes.data ?? []) as { id: string; task_id: string; body: string; done: boolean }[];
  if (movesRes.error) logServerError("loopboard.moves.load", movesRes.error);
  const moveRows = (movesRes.data ?? []) as MoveRow[];
  const columnRows = (columnsRes.data ?? []) as ColumnRow[];
  const taskRows = (tasksRes.data ?? []) as TaskRow[];
  const commentRows = (commentsRes.data ?? []) as CommentRow[];

  const slotIds = taskRows.map((t) => t.document_requirement_id).filter(isUuid);
  const docsRes = fellow
    ? { data: slotIds.length ? await fellowDocRows(client, studentId) : [] }
    : slotIds.length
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

  // B7: the card a task waits on, and whether that card is in Completed.
  const waitsOn = (task: TaskRow): Card["waitsOn"] => {
    const pre = task.prerequisite_task_id ? taskRows.find((t) => t.id === task.prerequisite_task_id) : undefined;
    return pre ? { id: pre.id, title: pre.title, done: keyById.get(pre.column_id) === "completed" } : undefined;
  };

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
        reviewedBy: d.reviewed_at ? "Mentor" : undefined,
        ...(fellow ? { locked: true } : {})
      }));
    const suggestedByStudent = task.created_by === studentId;
    const timeline: TimelineEntry[] = [
      suggestedByStudent
        ? { id: `${task.id}:created`, at: task.created_at, kind: "created", actorName: "Student", actorRole: "student", text: "Suggested this card" }
        : { id: `${task.id}:created`, at: task.created_at, kind: "created", actorName: "Mentor", actorRole: "mentor", text: "Card created" }
    ];
    for (const d of docs) {
      timeline.push({ id: `${d.id}:up`, at: d.uploadedAt, kind: "upload", actorName: "Student", actorRole: "student", text: d.locked ? `Uploaded v${d.version}` : `Uploaded v${d.version} · ${d.fileName}`, versionId: d.id, status: d.status });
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
      const named = mentionsByComment.get(c.id);
      timeline.push({
        id: c.id, at: c.created_at, kind: "comment", actorName: fromStudent ? "Student" : "Mentor", actorRole: fromStudent ? "student" : "mentor", text: c.body,
        ...(c.visibility === "staff_only" ? { staffOnly: true } : {}),
        ...(named?.length ? { mentions: named } : {})
      });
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
      slotId: task.document_requirement_id ?? undefined,
      docs,
      timeline,
      checklist: checkRows.filter((c) => c.task_id === task.id).map((c) => ({ id: c.id, text: c.body, done: c.done })),
      tags: tagsByTask.get(task.id) ?? [],
      ...(waitsOn(task) ? { waitsOn: waitsOn(task) } : {}),
      ...(task.plan_when || task.plan_where ? { plan: { when: task.plan_when ?? "", where: task.plan_where ?? "" } } : {}),
      ...(suggestedByStudent ? { byStudent: true } : {}),
      ...(task.status === "draft" || task.status === "suggested" ? { status: task.status } : {}),
      updatedAt: task.updated_at
    });
  }
  return { columns, cards, people, tags, quickReplies };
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

async function doneFor(client: SupabaseClient, studentId: string, fellow?: FellowLevel): Promise<LiveResult> {
  return { ok: true, board: await loadLiveBoard(client, studentId, fellow) };
}

async function refusedFor(client: SupabaseClient, studentId: string, status: number, message: string, fellow?: FellowLevel): Promise<LiveResult> {
  return { ok: false, status, message, board: await loadLiveBoard(client, studentId, fellow) };
}

/** JSON actions shared by the student and staff routes. `role` comes from the server-side actor, never the body. */
export async function runLiveAction(
  client: SupabaseClient,
  ctx: { role: LiveRole; studentId: string; userId: string; fellow?: FellowLevel },
  input: Record<string, unknown>
): Promise<LiveResult> {
  const { role, studentId, userId, fellow } = ctx;
  const action = input.action;
  const done = (c: SupabaseClient, id: string) => doneFor(c, id, fellow);
  const refused = (c: SupabaseClient, id: string, status: number, message: string) => refusedFor(c, id, status, message, fellow);

  if (action === "move") {
    const target = await columnId(client, studentId, input.to);
    const index = Number.isSafeInteger(input.index) && Number(input.index) >= 0 ? Number(input.index) : null;
    if (!isUuid(input.cardId) || !target) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_move_task", { target_task: input.cardId, target_column: target, target_index: index });
    if (error) return refused(client, studentId, 403, dbMessage(error, "That move isn't allowed."));
    return done(client, studentId);
  }

  if (action === "uploaded") {
    if (role !== "student") return refused(client, studentId, 403, "Only the student uploads documents.");
    return afterUpload(client, studentId, input.cardId, input.documentId);
  }

  if (action === "comment") {
    if (!isUuid(input.cardId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    let body: string;
    try {
      body = cleanWorkspaceText(input.body, 4000);
    } catch {
      return refused(client, studentId, 400, "Write a message first.");
    }
    // R5: only staff may write a staff-only note; a student's comment is always visible (RLS refuses the rest too).
    const visibility = role === "mentor" && input.visibility === "staff_only" ? "staff_only" : "student_visible";
    // R3: only ids picked from the mention list are sent; the database re-checks every one and
    // returns the people who can't see this board yet (they're told only after access is approved).
    const mentionIds = Array.isArray(input.mentionIds) ? [...new Set(input.mentionIds.filter(isUuid))] : [];
    if (mentionIds.length > 10) return refused(client, studentId, 400, DB_MESSAGES.loopboard_too_many_mentions);
    const card = await client.from("student_tasks").select("id").eq("id", input.cardId).eq("student_id", studentId).maybeSingle();
    if (!card.data) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { data, error } = await client.rpc("loopboard_post_comment", {
      target_task: input.cardId, comment_body: body, comment_visibility: visibility, mention_ids: mentionIds
    });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to post the reply."));
    const waiting = ((data ?? []) as Array<{ user_id: string; person: string }>).map((w) => ({ id: w.user_id, name: w.person }));
    return { ok: true, board: await loadLiveBoard(client, studentId, fellow), ...(waiting.length ? { waiting } : {}) };
  }

  if (action === "check-toggle") {
    // B1: student or managing staff tick a line; the database checks who may.
    if (!isUuid(input.itemId) || typeof input.done !== "boolean") return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_toggle_check", { target_item: input.itemId, mark_done: input.done });
    if (error) return refused(client, studentId, 404, dbMessage(error, DB_MESSAGES.loopboard_not_found));
    return done(client, studentId);
  }

  if (action === "suggest") {
    // B3: a student proposes a card; it waits in Journey Map until the mentor accepts or declines.
    if (role !== "student") return refused(client, studentId, 403, "Only the student suggests cards.");
    const title = typeof input.title === "string" ? input.title.trim() : "";
    const details = typeof input.body === "string" ? input.body.trim() : "";
    if (!title || title.length > 255 || details.length > 2000) return refused(client, studentId, 400, DB_MESSAGES.loopboard_bad_suggestion);
    const { error } = await client.rpc("loopboard_suggest_card", { card_title: title, card_details: details });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to send the suggestion."));
    return done(client, studentId);
  }

  if (action === "tags") {
    // B5: one tap sends the card's new full tag set. Staff who manage the student and edit fellows
    // tag any card; the student only cards they made. The database checks who may, and the limits.
    if (!isUuid(input.cardId) || !Array.isArray(input.tagIds)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const tagIds = [...new Set(input.tagIds.filter(isUuid))];
    if (tagIds.length > MAX_CARD_TAGS) return refused(client, studentId, 400, DB_MESSAGES.loopboard_too_many_card_tags);
    if (fellow === "view") return refused(client, studentId, 403, DB_MESSAGES.loopboard_tags_forbidden);
    const card = await client.from("student_tasks").select("id").eq("id", input.cardId).eq("student_id", studentId).maybeSingle();
    if (!card.data) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_set_card_tags", { target_task: input.cardId, tag_ids: tagIds });
    if (error) return refused(client, studentId, 403, dbMessage(error, "Unable to change the tags."));
    return done(client, studentId);
  }

  if (action === "prerequisite") {
    // B7: staff who manage the student, or fellows with edit access, set or clear "Must finish first".
    if (role !== "mentor" || fellow === "view") return refused(client, studentId, 403, "Only your mentor can do that.");
    if (!isUuid(input.cardId) || (input.prerequisiteId !== null && !isUuid(input.prerequisiteId))) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_set_prerequisite", { target_task: input.cardId, prerequisite: input.prerequisiteId });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to change the lock."));
    return done(client, studentId);
  }

  if (action === "plan") {
    // B8: only the student writes their own when/where plan; the database checks the card and limits.
    if (role !== "student") return refused(client, studentId, 403, DB_MESSAGES.loopboard_plan_student_only);
    const when = typeof input.when === "string" ? input.when.trim() : "";
    const where = typeof input.where === "string" ? input.where.trim() : "";
    if (!isUuid(input.cardId) || typeof input.when !== "string" || typeof input.where !== "string") return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    if (when.length > MAX_PLAN_LENGTH || where.length > MAX_PLAN_LENGTH || /[\r\n]/.test(when + where)) return refused(client, studentId, 400, DB_MESSAGES.loopboard_plan_invalid);
    const { error } = await client.rpc("loopboard_set_card_plan", { target_task: input.cardId, new_when: when, new_where: where });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to save your plan."));
    return done(client, studentId);
  }

  if (action === "withdraw") {
    if (role !== "student" || !isUuid(input.cardId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_withdraw_suggestion", { target_task: input.cardId });
    if (error) return refused(client, studentId, 404, dbMessage(error, DB_MESSAGES.loopboard_not_found));
    return done(client, studentId);
  }

  if (role !== "mentor") return refused(client, studentId, 403, "Only your mentor can do that.");

  // D1: a fellow with edit access works on cards, checklist, card comments, moves, drafts and templates,
  // but never on column rules, document reviews or who else gets access. The database refuses these too.
  if (fellow && (action === "rule" || action === "review" || action === "access-request")) {
    return refused(client, studentId, 403, "Only the student's mentor can do that.");
  }

  if (action === "access-request") {
    // R2: the assigned mentor (or manage_all staff) asks for a colleague's help; a super admin approves.
    const level = input.level === "edit" ? "edit" : input.level === "view" ? "view" : null;
    const days = Number(input.days);
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (!isUuid(input.granteeId) || !level || !Number.isInteger(days) || days < 1 || days > 90 || !reason || reason.length > 500) {
      return refused(client, studentId, 400, DB_MESSAGES.loopboard_bad_access_request);
    }
    const { data, error } = await client.rpc("loopboard_request_access", {
      target_student: studentId, target_grantee: input.granteeId, target_level: level, target_days: days, target_reason: reason
    });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to send the request."));
    const board = await loadLiveBoard(client, studentId, fellow);
    const made = board.people?.find((p) => p.grantId === data);
    return {
      ok: true,
      board,
      note: made?.status === "active" ? `Access given to ${made.person}.` : "Request sent. A super admin will approve or decline it."
    };
  }

  if (action === "access-revoke") {
    if (!isUuid(input.grantId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { error } = await client.rpc("loopboard_revoke_access", { target_grant: input.grantId });
    if (error) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    return { ok: true, board: await loadLiveBoard(client, studentId, fellow), note: "Access removed." };
  }

  if (action === "apply-template") {
    // B2: every template card arrives as a draft in Journey Map; the database checks who may apply.
    if (!isUuid(input.templateId)) return refused(client, studentId, 404, "Template not found.");
    const { data, error } = await client.rpc("loopboard_apply_template", { target_student: studentId, target_template: input.templateId });
    if (error) return refused(client, studentId, 404, dbMessage(error, "Template not found."));
    const made = typeof data === "number" ? data : 0;
    return { ok: true, board: await loadLiveBoard(client, studentId, fellow), note: `${made} draft ${made === 1 ? "card" : "cards"} added. Review and publish them.` };
  }

  if (action === "delete-draft") {
    if (!isUuid(input.cardId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { data, error } = await client
      .from("student_tasks")
      .delete()
      .eq("id", input.cardId)
      .eq("student_id", studentId)
      .eq("status", "draft")
      .select("id");
    if (error || !data?.length) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    return done(client, studentId);
  }

  if (action === "publish" || action === "accept" || action === "decline") {
    // B3/B4: accept a suggestion or publish a draft (both become live); decline removes a suggestion.
    if (!isUuid(input.cardId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const owned = await client.from("student_tasks").select("id").eq("id", input.cardId).eq("student_id", studentId).maybeSingle();
    if (!owned.data) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const fn = action === "decline" ? "loopboard_decline_suggestion" : "loopboard_set_card_live";
    const { error } = await client.rpc(fn, { target_task: input.cardId });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to update the card."));
    return done(client, studentId);
  }

  if (action === "check-add") {
    if (!isUuid(input.cardId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    let text: string;
    try {
      text = cleanWorkspaceText(input.text, 255);
    } catch {
      return refused(client, studentId, 400, "Write the checklist item first.");
    }
    const card = await client.from("student_tasks").select("id").eq("id", input.cardId).eq("student_id", studentId).maybeSingle();
    if (!card.data) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const last = await client
      .from("student_task_checklist_items")
      .select("sort_order")
      .eq("task_id", input.cardId)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const sort = ((last.data as { sort_order?: number } | null)?.sort_order ?? 0) + 1;
    const { error } = await client
      .from("student_task_checklist_items")
      .insert({ task_id: input.cardId, student_id: studentId, body: text, sort_order: sort });
    if (error) return refused(client, studentId, 400, dbMessage(error, "Unable to add the item."));
    return done(client, studentId);
  }

  if (action === "check-remove") {
    if (!isUuid(input.itemId)) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    const { data, error } = await client
      .from("student_task_checklist_items")
      .delete()
      .eq("id", input.itemId)
      .eq("student_id", studentId)
      .select("id");
    if (error || !data?.length) return refused(client, studentId, 404, DB_MESSAGES.loopboard_not_found);
    return done(client, studentId);
  }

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
    // B4: a draft stays with staff until published. Its document slot is made on publish (B2 document_on_publish),
    // because a slot would already show in the student's Upload Your Docs.
    const draft = input.draft === true;
    const needsDoc = input.needsDoc === true && !fellow;
    const { data, error } = await client
      .from("student_tasks")
      .insert({
        student_id: studentId, column_id: target, title, details, accent,
        status: draft ? "draft" : "live", document_on_publish: draft && needsDoc,
        created_by: userId, updated_by: userId
      })
      .select("id")
      .single();
    if (error || !data) return refused(client, studentId, 400, "Unable to add the card.");
    const id = (data as { id: string }).id;
    await client.rpc("loopboard_move_task", { target_task: id, target_column: target, target_index: null });
    if (needsDoc && !draft) {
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
/**
 * After a direct upload (browser → Storage via /api/premium/documents/upload-session + finalize,
 * the same Phase 4D path as Upload Your Docs), the board asks for a fresh copy.
 * Lab stand-in (see canSimulateScan): marks the new card document clean; anywhere else this only reloads the board.
 */
async function afterUpload(client: SupabaseClient, studentId: string, cardId: unknown, documentId: unknown): Promise<LiveResult> {
  if (canSimulateScan() && isUuid(documentId)) {
    const slot = await taskSlot(client, studentId, cardId);
    const { data } = slot
      ? await client.from("student_documents").select("id").eq("id", documentId).eq("student_id", studentId).eq("requirement_id", slot).eq("scan_status", "pending").maybeSingle()
      : { data: null };
    if (data) {
      const scanned = await createSupabaseAdminClient().rpc("set_document_scan_result", { target_document: documentId, verdict: "clean", detail_code: "local_dev_simulated" });
      if (scanned.error) logServerError("loopboard_local_scan_failed", scanned.error, {});
    }
  }
  return doneFor(client, studentId);
}

/**
 * A card file as a short-lived signed Storage link (same rule and lifetime as Upload Your Docs).
 * The bytes go from Storage straight to the browser, so Vercel's 4.5 MB response limit never applies.
 * Only for a document the caller can read through RLS AND the scanner marked clean.
 */
export async function liveFileLink(
  client: SupabaseClient,
  studentId: string,
  documentId: string | null
): Promise<{ url: string; documentId: string } | null> {
  if (!isUuid(documentId)) return null;
  const { data } = await client
    .from("student_documents")
    .select("storage_path,scan_status,purged_at,mime_type")
    .eq("id", documentId)
    .eq("student_id", studentId)
    .maybeSingle();
  const row = data as { storage_path: string; scan_status: string; purged_at: string | null; mime_type: string } | null;
  if (!row || row.scan_status !== "clean" || row.purged_at || !isAcceptedDocumentMime(row.mime_type)) return null;
  const signed = await createSupabaseAdminClient()
    .storage.from(STUDENT_DOCUMENT_BUCKET)
    .createSignedUrl(row.storage_path, STUDENT_DOCUMENT_SIGNED_URL_SECONDS);
  if (signed.error || !signed.data?.signedUrl) {
    if (signed.error) logServerError("loopboard_signed_url_failed", signed.error, {});
    return null;
  }
  return { url: signed.data.signedUrl, documentId };
}
