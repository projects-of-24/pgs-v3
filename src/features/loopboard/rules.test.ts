import { describe, expect, it } from "vitest";
import {
  addCard,
  addComment,
  canMove,
  cardDocState,
  cardsIn,
  defaultColumns,
  moveCard,
  reviewDoc,
  setColumnRule,
  uploadDoc,
  type Actor,
  type Board
} from "./rules";

const student: Actor = { role: "student", name: "S" };
const mentor: Actor = { role: "mentor", name: "M" };

function board(): Board {
  const b: Board = { columns: defaultColumns(), cards: [] };
  const r = addCard(b, mentor, { title: "SOP writing", body: "", accent: "pink", important: false, needsDoc: true });
  if (!r.ok) throw new Error(r.reason);
  return r.board;
}

const pdf = (id: string) => ({ fileName: "sop.pdf", mime: "application/pdf", size: 1000, versionId: id });

describe("loopboard rules", () => {
  it("only mentors add cards and change column rules", () => {
    const b = board();
    expect(addCard(b, student, { title: "x", body: "", accent: "none", important: false, needsDoc: false }).ok).toBe(false);
    expect(setColumnRule(b, student, "completed", true).ok).toBe(false);
    expect(setColumnRule(b, mentor, "completed", true).ok).toBe(true);
  });

  it("student moves only between student columns; mentor moves anywhere", () => {
    const b = board();
    const id = b.cards[0].id;
    expect(canMove(b, student, id, "in_progress").ok).toBe(true);
    expect(canMove(b, student, id, "completed").ok).toBe(false);
    expect(canMove(b, mentor, id, "completed").ok).toBe(true);

    const done = moveCard(b, mentor, id, "completed", 0);
    if (!done.ok) throw new Error(done.reason);
    expect(canMove(done.board, student, id, "journey_map").ok).toBe(false);
  });

  it("column rule toggle changes what a student may do", () => {
    const b = board();
    const off = setColumnRule(b, mentor, "in_progress", false);
    if (!off.ok) throw new Error(off.reason);
    expect(canMove(off.board, student, b.cards[0].id, "in_progress").ok).toBe(false);
  });

  it("upload = submit: version in review, card auto-moves to Draft Phase", () => {
    const b = board();
    const id = b.cards[0].id;
    expect(uploadDoc(b, mentor, id, pdf("v1")).ok).toBe(false);
    const up = uploadDoc(b, student, id, pdf("v1"));
    if (!up.ok) throw new Error(up.reason);
    const card = up.board.cards[0];
    expect(card.columnKey).toBe("draft_phase");
    expect(cardDocState(card)).toBe("in_review");
    expect(uploadDoc(up.board, student, id, pdf("v2")).ok).toBe(false);
  });

  it("refuses uploads on cards the mentor did not mark", () => {
    const b = board();
    const r = addCard(b, mentor, { title: "Call", body: "", accent: "none", important: false, needsDoc: false });
    if (!r.ok) throw new Error(r.reason);
    const plain = r.board.cards[1];
    expect(uploadDoc(r.board, student, plain.id, pdf("v1")).ok).toBe(false);
  });

  it("refuses bad files", () => {
    const b = board();
    const id = b.cards[0].id;
    expect(uploadDoc(b, student, id, { ...pdf("v1"), mime: "application/zip" }).ok).toBe(false);
    expect(uploadDoc(b, student, id, { ...pdf("v1"), size: 6 * 1024 * 1024 }).ok).toBe(false);
  });

  it("reject → thread note, stays in Draft Phase, v2 allowed; approve → Completed", () => {
    let b = board();
    const id = b.cards[0].id;
    const up = uploadDoc(b, student, id, pdf("v1"));
    if (!up.ok) throw new Error(up.reason);
    b = up.board;

    expect(reviewDoc(b, mentor, id, "reject", "  ").ok).toBe(false);
    expect(reviewDoc(b, student, id, "approve", "").ok).toBe(false);

    const rej = reviewDoc(b, mentor, id, "reject", "intro too generic");
    if (!rej.ok) throw new Error(rej.reason);
    b = rej.board;
    let card = b.cards[0];
    expect(card.columnKey).toBe("draft_phase");
    expect(cardDocState(card)).toBe("changes_requested");
    expect(card.timeline.at(-1)?.text).toContain("intro too generic");

    const v2 = uploadDoc(b, student, id, pdf("v2"));
    if (!v2.ok) throw new Error(v2.reason);
    b = v2.board;
    expect(b.cards[0].docs).toHaveLength(2);

    const ok = reviewDoc(b, mentor, id, "approve", "");
    if (!ok.ok) throw new Error(ok.reason);
    card = ok.board.cards[0];
    expect(card.columnKey).toBe("completed");
    expect(cardDocState(card)).toBe("approved");
  });

  it("ordering: a move changes only the moved card's position", () => {
    let b = board();
    for (const title of ["B", "C"]) {
      const r = addCard(b, mentor, { title, body: "", accent: "none", important: false, needsDoc: false });
      if (!r.ok) throw new Error(r.reason);
      b = r.board;
    }
    const [a, , c] = cardsIn(b, "journey_map");
    const moved = moveCard(b, student, c.id, "journey_map", 0);
    if (!moved.ok) throw new Error(moved.reason);
    expect(cardsIn(moved.board, "journey_map").map((x) => x.title)).toEqual(["C", "SOP writing", "B"]);
    expect(moved.board.cards.find((x) => x.id === a.id)?.sortKey).toBe(a.sortKey);
  });

  it("comments go to the card thread", () => {
    const b = board();
    const r = addComment(b, student, b.cards[0].id, "ok fixing");
    if (!r.ok) throw new Error(r.reason);
    expect(r.board.cards[0].timeline.at(-1)?.kind).toBe("comment");
  });
});
