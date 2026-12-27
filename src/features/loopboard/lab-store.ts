/**
 * LB-LAB in-memory store — dev server only. Restarting `pnpm dev` (or "Reset lab") wipes it.
 * Real data lives in student_board_columns / student_tasks / student_documents after LB-3.
 * Seed cards are LAB FIXTURES (not real students, not CMS copy).
 */
import { defaultColumns, newId, type Board, type Card, type ColumnKey } from "./rules";

export type StoredFile = { mime: string; fileName: string; bytes: Uint8Array };

type LabState = { board: Board; files: Map<string, StoredFile> };

const KEY = "__pgsLoopboardLab";

function seedCard(columnKey: ColumnKey, sortKey: number, partial: Partial<Card> & Pick<Card, "title">): Card {
  const at = new Date().toISOString();
  return {
    id: newId("c"),
    columnKey,
    sortKey,
    body: "",
    accent: "none",
    important: false,
    needsDoc: false,
    docs: [],
    timeline: [
      { id: newId("t"), at, kind: "created", actorName: "Mentor (lab)", actorRole: "mentor", text: partial.needsDoc ? "created this card · document needed" : "created this card" }
    ],
    updatedAt: at,
    ...partial
  };
}

function seedBoard(): Board {
  return {
    columns: defaultColumns(),
    cards: [
      seedCard("journey_map", 1000, { title: "SOP writing", body: "First draft of your Statement of Purpose. Keep it to two pages.", accent: "pink", important: true, needsDoc: true }),
      seedCard("journey_map", 2000, { title: "Passport scan", body: "Front and back in one PDF.", accent: "purple", needsDoc: true }),
      seedCard("journey_map", 3000, { title: "Shortlist 5 universities", body: "Pick from the country pages and list them here." }),
      seedCard("in_progress", 1000, { title: "IELTS practice test", body: "Upload your score sheet when done.", accent: "mint", needsDoc: true }),
      seedCard("completed", 1000, { title: "Kick-off call", body: "Intro call with your mentor.", accent: "green" })
    ]
  };
}

function state(): LabState {
  const g = globalThis as unknown as Record<string, LabState | undefined>;
  if (!g[KEY]) g[KEY] = { board: seedBoard(), files: new Map() };
  return g[KEY] as LabState;
}

export function getBoard(): Board {
  return state().board;
}

export function setBoard(board: Board): void {
  state().board = board;
}

export function putFile(id: string, file: StoredFile): void {
  state().files.set(id, file);
}

export function getFile(id: string): StoredFile | undefined {
  return state().files.get(id);
}

export function resetLab(): Board {
  const g = globalThis as unknown as Record<string, LabState | undefined>;
  g[KEY] = { board: seedBoard(), files: new Map() };
  return g[KEY].board;
}
