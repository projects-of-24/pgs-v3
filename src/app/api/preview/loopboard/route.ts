/**
 * LB-LAB API — Loopboard lab backend (dev only).
 *
 * Every write runs through src/features/loopboard/rules.ts on the SERVER, so the
 * student/mentor controls are enforced here, not just hidden in the UI.
 *
 * LAB ONLY: the actor comes from the `as` field (Student / Mentor switch). The real
 * API (LB-3+) takes the actor from the Supabase session + mentor_assignments and
 * never trusts the client. Disabled on Vercel production.
 */
import { NextResponse } from "next/server";
import { getBoard, getFile, putFile, resetLab, setBoard } from "@/features/loopboard/lab-store";
import {
  addCard,
  addComment,
  CARD_ACCENTS,
  COLUMN_KEYS,
  moveCard,
  newId,
  reviewDoc,
  setColumnRule,
  uploadDoc,
  validateFile,
  type Actor,
  type CardAccent,
  type ColumnKey,
  type RuleResult
} from "@/features/loopboard/rules";

export const dynamic = "force-dynamic";

const LAB_ACTORS: Record<string, Actor> = {
  student: { role: "student", name: "Student (lab)" },
  mentor: { role: "mentor", name: "Mentor (lab)" }
};

function labDisabled(): boolean {
  return process.env.VERCEL_ENV === "production";
}

const notFound = () => NextResponse.json({ ok: false, message: "Not found." }, { status: 404 });

function actorFrom(value: unknown): Actor | null {
  return typeof value === "string" && value in LAB_ACTORS ? LAB_ACTORS[value] : null;
}

function isColumn(value: unknown): value is ColumnKey {
  return typeof value === "string" && (COLUMN_KEYS as readonly string[]).includes(value);
}

function respond(result: RuleResult) {
  if (!result.ok) return NextResponse.json({ ok: false, message: result.reason, board: getBoard() }, { status: 403 });
  setBoard(result.board);
  return NextResponse.json({ ok: true, board: result.board, note: result.note ?? null });
}

export async function GET(request: Request) {
  if (labDisabled()) return notFound();
  const fileId = new URL(request.url).searchParams.get("file");
  if (fileId) {
    const file = getFile(fileId);
    if (!file) return notFound();
    return new NextResponse(file.bytes as unknown as BodyInit, {
      headers: {
        "content-type": file.mime,
        "content-disposition": `inline; filename="${encodeURIComponent(file.fileName)}"`,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store"
      }
    });
  }
  return NextResponse.json({ ok: true, board: getBoard() });
}

export async function POST(request: Request) {
  if (labDisabled()) return notFound();

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.startsWith("multipart/form-data")) {
    const form = await request.formData();
    const actor = actorFrom(form.get("as"));
    const cardId = form.get("cardId");
    const file = form.get("file");
    if (!actor || typeof cardId !== "string" || !(file instanceof File)) {
      return NextResponse.json({ ok: false, message: "Bad upload." }, { status: 400 });
    }
    const check = validateFile({ fileName: file.name, mime: file.type, size: file.size });
    if (!check.ok) return NextResponse.json({ ok: false, message: check.reason, board: getBoard() }, { status: 400 });
    const versionId = newId("v");
    const result = uploadDoc(getBoard(), actor, cardId, { fileName: file.name, mime: file.type, size: file.size, versionId });
    if (result.ok) putFile(versionId, { mime: file.type, fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    return respond(result);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "Bad request." }, { status: 400 });
  }

  if (body.action === "reset") return NextResponse.json({ ok: true, board: resetLab() });

  const actor = actorFrom(body.as);
  if (!actor) return NextResponse.json({ ok: false, message: "Unknown actor." }, { status: 400 });
  const board = getBoard();

  switch (body.action) {
    case "move": {
      if (typeof body.cardId !== "string" || !isColumn(body.to) || typeof body.index !== "number") break;
      return respond(moveCard(board, actor, body.cardId, body.to, body.index));
    }
    case "add": {
      const accent = (CARD_ACCENTS as readonly string[]).includes(String(body.accent)) ? (body.accent as CardAccent) : "none";
      return respond(
        addCard(board, actor, {
          title: String(body.title ?? ""),
          body: String(body.body ?? ""),
          accent,
          important: body.important === true,
          needsDoc: body.needsDoc === true
        })
      );
    }
    case "rule": {
      if (!isColumn(body.column) || typeof body.studentCanDrop !== "boolean") break;
      return respond(setColumnRule(board, actor, body.column, body.studentCanDrop));
    }
    case "review": {
      if (typeof body.cardId !== "string" || (body.decision !== "approve" && body.decision !== "reject")) break;
      return respond(reviewDoc(board, actor, body.cardId, body.decision, String(body.note ?? "")));
    }
    case "comment": {
      if (typeof body.cardId !== "string") break;
      return respond(addComment(board, actor, body.cardId, String(body.body ?? "")));
    }
  }
  return NextResponse.json({ ok: false, message: "Bad request." }, { status: 400 });
}
