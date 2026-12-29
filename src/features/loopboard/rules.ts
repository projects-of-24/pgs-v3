/**
 * Loopboard rules engine (LB-LAB, 2026-12-26).
 *
 * Pure functions: board in → board out (or a refusal). No React, no database.
 * The lab API runs these on the server; the real Supabase move/upload/review
 * functions (LB-3) must enforce exactly the same rules.
 *
 * Owner locks (docs pending in LOOPBOARD-KANBAN.md):
 * - Columns = existing defaults: Journey Map → In Progress → Draft Phase → Completed.
 * - Per-column rule `studentCanDrop`: a student may move a card only between columns
 *   that allow it (in AND out). Mentor moves anything.
 * - Docs only on cards the mentor marked `needsDoc`. Student upload = submit → card
 *   auto-moves to Draft Phase.
 * - Mentor approve → card auto-moves to Completed.
 * - Mentor reject → reason lands in the SAME card thread, card stays in Draft Phase
 *   with a "Changes requested" badge; the next upload is v2.
 */

export const COLUMN_KEYS = ["journey_map", "in_progress", "draft_phase", "completed"] as const;
export type ColumnKey = (typeof COLUMN_KEYS)[number];

export const CARD_ACCENTS = ["none", "pink", "purple", "mint", "green"] as const;
export type CardAccent = (typeof CARD_ACCENTS)[number];

export type Role = "student" | "mentor";
export type Actor = { role: Role; name: string };

export type DocStatus = "in_review" | "approved" | "rejected";

export type DocVersion = {
  id: string;
  version: number;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  status: DocStatus;
  reviewNote?: string;
  reviewedBy?: string;
  /** R2b (D2): a fellow mentor sees that a version exists, never the file itself. */
  locked?: boolean;
};

export type TimelineKind = "created" | "move" | "upload" | "review" | "comment";

export type TimelineEntry = {
  id: string;
  at: string;
  kind: TimelineKind;
  actorName: string;
  actorRole: Role | "system";
  text: string;
  status?: DocStatus;
  versionId?: string;
  /** R5: comment only staff can read (RLS hides it from the student). */
  staffOnly?: boolean;
  /** R3: display names mentioned in this comment (shown as chips). */
  mentions?: string[];
};

/** R3: someone the signed-in person may @mention on this board. */
export type Mentionable = { id: string; name: string; canSee: boolean };

/** B5: a tag from the shared list (admins manage it). Archived tags stay on cards but can't be added. */
export type TagColor = "pink" | "red" | "purple" | "mint" | "green" | "black";
export const TAG_COLORS: readonly TagColor[] = ["pink", "red", "purple", "mint", "green", "black"];
export type Tag = { id: string; name: string; color: TagColor; active: boolean };
export const MAX_CARD_TAGS = 6;

/** B1: one checklist line inside a card (live board only). */
export type CheckItem = { id: string; text: string; done: boolean };

export type Card = {
  id: string;
  columnKey: ColumnKey;
  sortKey: number;
  title: string;
  body: string;
  accent: CardAccent;
  important: boolean;
  needsDoc: boolean;
  /** Live only: the card's document slot (student_document_requirements id) for direct upload. */
  slotId?: string;
  docs: DocVersion[];
  timeline: TimelineEntry[];
  /** B1: checklist items, in order (live board only). */
  checklist?: CheckItem[];
  /** B5 (live board only): tag ids, in list order. */
  tags?: string[];
  /** B7: the card this one waits on ("Must finish first"); done = that card is in Completed. */
  waitsOn?: { id: string; title: string; done: boolean };
  /** B8: the student's plan for doing this card (only the student writes it). */
  plan?: { when: string; where: string };
  /** B5: the student made this card (their suggestion), so the student may tag it. */
  byStudent?: boolean;
  /** B3/B4 (live board only): absent = live; draft = only staff see it; suggested = student proposal waiting for the mentor. */
  status?: "draft" | "suggested";
  updatedAt: string;
};

export type Column = { key: ColumnKey; title: string; studentCanDrop: boolean };

/**
 * R2b: someone besides the student and the assigned mentor who can see this board.
 * Student and fellows get live grants only, without reasons (D4); the board's manager also
 * gets open requests with who asked and why.
 */
export type AccessPerson = {
  grantId: string;
  person: string;
  level: "view" | "edit";
  status: "active" | "requested";
  expiresAt: string | null;
  requestedBy?: string;
  reason?: string;
};

/** B6: ready-made lines (admins edit them). Each reader only gets the lists their role may read. */
export type QuickReplies = { staff: string[]; student: string[]; helper: string[]; planWhen: string[]; planWhere: string[] };
export type SnippetKind = "reply_staff" | "reply_student" | "helper" | "plan_when" | "plan_where";
export const SNIPPET_KINDS: readonly SnippetKind[] = ["reply_staff", "reply_student", "helper", "plan_when", "plan_where"];
/** B8: each plan field holds up to this many characters. */
export const MAX_PLAN_LENGTH = 120;

export type Board = { columns: Column[]; cards: Card[]; people?: AccessPerson[]; tags?: Tag[]; quickReplies?: QuickReplies };

export type RuleResult = { ok: true; board: Board; note?: string } | { ok: false; reason: string };

/** Same file rule as `student_documents` today (5 MB, PDF/JPG/PNG/Word) + video for the lab (OPEN: needs a DB type change). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const DB_ALLOWED_MIME = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
] as const;
export const LAB_VIDEO_MIME = ["video/mp4", "video/webm", "video/quicktime"] as const;
export const LAB_ALLOWED_MIME: readonly string[] = [...DB_ALLOWED_MIME, ...LAB_VIDEO_MIME];

export const COLUMN_TITLES: Record<ColumnKey, string> = {
  journey_map: "Journey Map",
  in_progress: "In Progress",
  draft_phase: "Draft Phase",
  completed: "Completed"
};

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}`;
}

const nowIso = () => new Date().toISOString();

function entry(actor: Actor | "system", kind: TimelineKind, text: string, extra: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    id: newId("t"),
    at: nowIso(),
    kind,
    actorName: actor === "system" ? "Loopboard" : actor.name,
    actorRole: actor === "system" ? "system" : actor.role,
    text,
    ...extra
  };
}

export function latestDoc(card: Card): DocVersion | undefined {
  return card.docs.length ? card.docs[card.docs.length - 1] : undefined;
}

export type CardDocState = "none" | "needed" | "in_review" | "changes_requested" | "approved";

export function cardDocState(card: Card): CardDocState {
  if (!card.needsDoc) return "none";
  const latest = latestDoc(card);
  if (!latest) return "needed";
  if (latest.status === "in_review") return "in_review";
  if (latest.status === "rejected") return "changes_requested";
  return "approved";
}

function column(board: Board, key: ColumnKey): Column | undefined {
  return board.columns.find((c) => c.key === key);
}

function findCard(board: Board, cardId: string): Card | undefined {
  return board.cards.find((c) => c.id === cardId);
}

function replaceCard(board: Board, card: Card): Board {
  return { ...board, cards: board.cards.map((c) => (c.id === card.id ? card : c)) };
}

export function cardsIn(board: Board, key: ColumnKey): Card[] {
  return board.cards.filter((c) => c.columnKey === key).sort((a, b) => a.sortKey - b.sortKey);
}

/** Position number between neighbours, so a move changes only the moved card (Plane-style float order). */
export function sortKeyAt(board: Board, key: ColumnKey, index: number, movingId?: string): number {
  const list = cardsIn(board, key).filter((c) => c.id !== movingId);
  const clamped = Math.max(0, Math.min(index, list.length));
  const before = list[clamped - 1]?.sortKey;
  const after = list[clamped]?.sortKey;
  if (before === undefined && after === undefined) return 1000;
  if (before === undefined) return (after as number) - 1000;
  if (after === undefined) return before + 1000;
  return (before + after) / 2;
}

/** Can this actor drag this card into this column? Used by the UI (grey-out) AND the server (refuse). */
export function canMove(board: Board, actor: Actor, cardId: string, to: ColumnKey): { ok: true } | { ok: false; reason: string } {
  const card = findCard(board, cardId);
  if (!card) return { ok: false, reason: "Card not found." };
  const target = column(board, to);
  if (!target) return { ok: false, reason: "Column not found." };
  if (actor.role === "mentor") return { ok: true };
  if (card.status === "suggested") return { ok: false, reason: "Waiting for your mentor to accept this suggestion." };
  if (to !== card.columnKey && card.waitsOn && !card.waitsOn.done) {
    return { ok: false, reason: "This card is locked until the card it waits on is in Completed." };
  }
  const source = column(board, card.columnKey);
  if (!source?.studentCanDrop) return { ok: false, reason: `Only your mentor can move cards out of ${source?.title ?? "this column"}.` };
  if (!target.studentCanDrop) return { ok: false, reason: `Only your mentor can move cards into ${target.title}.` };
  return { ok: true };
}

export function moveCard(board: Board, actor: Actor, cardId: string, to: ColumnKey, index: number): RuleResult {
  const allowed = canMove(board, actor, cardId, to);
  if (!allowed.ok) return allowed;
  const card = findCard(board, cardId) as Card;
  const from = card.columnKey;
  const sortKey = sortKeyAt(board, to, index, cardId);
  const timeline =
    from === to
      ? card.timeline
      : [...card.timeline, entry(actor, "move", `moved ${COLUMN_TITLES[from]} → ${COLUMN_TITLES[to]}`)];
  return { ok: true, board: replaceCard(board, { ...card, columnKey: to, sortKey, timeline, updatedAt: nowIso() }) };
}

/** System move (after upload / approve). Ignores student column rules: the workflow itself moves the card. */
function autoMove(board: Board, card: Card, to: ColumnKey, why: string): Card {
  if (card.columnKey === to) return card;
  const sortKey = sortKeyAt(board, to, cardsIn(board, to).length, card.id);
  return {
    ...card,
    columnKey: to,
    sortKey,
    timeline: [...card.timeline, entry("system", "move", `${why} · moved ${COLUMN_TITLES[card.columnKey]} → ${COLUMN_TITLES[to]}`)]
  };
}

export type NewCardInput = { title: string; body: string; accent: CardAccent; important: boolean; needsDoc: boolean };

export function addCard(board: Board, actor: Actor, input: NewCardInput): RuleResult {
  if (actor.role !== "mentor") return { ok: false, reason: "Only a mentor can add cards." };
  const title = input.title.trim();
  if (title.length < 1 || title.length > 255) return { ok: false, reason: "Title must be 1–255 characters." };
  if (input.body.length > 6000) return { ok: false, reason: "Details must be under 6000 characters." };
  if (!CARD_ACCENTS.includes(input.accent)) return { ok: false, reason: "Unknown colour." };
  const card: Card = {
    id: newId("c"),
    columnKey: "journey_map",
    sortKey: sortKeyAt(board, "journey_map", cardsIn(board, "journey_map").length),
    title,
    body: input.body.trim(),
    accent: input.accent,
    important: input.important,
    needsDoc: input.needsDoc,
    docs: [],
    timeline: [entry(actor, "created", input.needsDoc ? "created this card · document needed" : "created this card")],
    updatedAt: nowIso()
  };
  return { ok: true, board: { ...board, cards: [...board.cards, card] } };
}

export function setColumnRule(board: Board, actor: Actor, key: ColumnKey, studentCanDrop: boolean): RuleResult {
  if (actor.role !== "mentor") return { ok: false, reason: "Only a mentor can change column rules." };
  if (!column(board, key)) return { ok: false, reason: "Column not found." };
  return {
    ok: true,
    board: { ...board, columns: board.columns.map((c) => (c.key === key ? { ...c, studentCanDrop } : c)) }
  };
}

export type UploadInput = { fileName: string; mime: string; size: number; versionId: string };

export function validateFile(input: Pick<UploadInput, "fileName" | "mime" | "size">): { ok: true } | { ok: false; reason: string } {
  if (!input.fileName || input.fileName.length > 255) return { ok: false, reason: "File name is missing or too long." };
  if (!LAB_ALLOWED_MIME.includes(input.mime)) return { ok: false, reason: "We accept PDF, JPG, PNG, Word and (lab only) video." };
  if (input.size < 1 || input.size > MAX_FILE_BYTES) return { ok: false, reason: "Make sure your file is under 5MB." };
  return { ok: true };
}

/** Student uploads = submits. New version, status in_review, card auto-moves to Draft Phase. */
export function uploadDoc(board: Board, actor: Actor, cardId: string, input: UploadInput): RuleResult {
  if (actor.role !== "student") return { ok: false, reason: "Only the student uploads to a card." };
  const card = findCard(board, cardId);
  if (!card) return { ok: false, reason: "Card not found." };
  if (!card.needsDoc) return { ok: false, reason: "Your mentor hasn't asked for a document on this card." };
  const state = cardDocState(card);
  if (state === "in_review") return { ok: false, reason: "Your last upload is still in review." };
  if (state === "approved") return { ok: false, reason: "This document is already approved." };
  const file = validateFile(input);
  if (!file.ok) return file;
  const version = card.docs.length + 1;
  const doc: DocVersion = {
    id: input.versionId,
    version,
    fileName: input.fileName,
    mime: input.mime,
    size: input.size,
    uploadedAt: nowIso(),
    uploadedBy: actor.name,
    status: "in_review"
  };
  let next: Card = {
    ...card,
    docs: [...card.docs, doc],
    timeline: [...card.timeline, entry(actor, "upload", `submitted v${version} · ${input.fileName}`, { versionId: doc.id, status: "in_review" })],
    updatedAt: nowIso()
  };
  next = autoMove(board, next, "draft_phase", "Submitted for review");
  return { ok: true, board: replaceCard(board, next), note: next.columnKey !== card.columnKey ? "moved" : undefined };
}

export function reviewDoc(board: Board, actor: Actor, cardId: string, decision: "approve" | "reject", note: string): RuleResult {
  if (actor.role !== "mentor") return { ok: false, reason: "Only a mentor reviews documents." };
  const card = findCard(board, cardId);
  if (!card) return { ok: false, reason: "Card not found." };
  const latest = latestDoc(card);
  if (!latest || latest.status !== "in_review") return { ok: false, reason: "Nothing waiting for review." };
  const reason = note.trim();
  if (decision === "reject" && reason.length < 1) return { ok: false, reason: "Write what needs to change." };
  if (reason.length > 2000) return { ok: false, reason: "Note must be under 2000 characters." };
  const status: DocStatus = decision === "approve" ? "approved" : "rejected";
  const docs = card.docs.map((d) =>
    d.id === latest.id ? { ...d, status, reviewNote: reason || undefined, reviewedBy: actor.name } : d
  );
  const text =
    decision === "approve"
      ? `approved v${latest.version}${reason ? ` — ${reason}` : ""}`
      : `requested changes on v${latest.version} — ${reason}`;
  let next: Card = {
    ...card,
    docs,
    timeline: [...card.timeline, entry(actor, "review", text, { versionId: latest.id, status })],
    updatedAt: nowIso()
  };
  if (decision === "approve") next = autoMove(board, next, "completed", "Approved");
  return { ok: true, board: replaceCard(board, next), note: next.columnKey !== card.columnKey ? "moved" : undefined };
}

export function addComment(board: Board, actor: Actor, cardId: string, body: string): RuleResult {
  const card = findCard(board, cardId);
  if (!card) return { ok: false, reason: "Card not found." };
  const text = body.trim();
  if (text.length < 1 || text.length > 4000) return { ok: false, reason: "Comment must be 1–4000 characters." };
  return {
    ok: true,
    board: replaceCard(board, { ...card, timeline: [...card.timeline, entry(actor, "comment", text)], updatedAt: nowIso() })
  };
}

export function defaultColumns(): Column[] {
  return [
    { key: "journey_map", title: COLUMN_TITLES.journey_map, studentCanDrop: true },
    { key: "in_progress", title: COLUMN_TITLES.in_progress, studentCanDrop: true },
    { key: "draft_phase", title: COLUMN_TITLES.draft_phase, studentCanDrop: true },
    { key: "completed", title: COLUMN_TITLES.completed, studentCanDrop: false }
  ];
}
