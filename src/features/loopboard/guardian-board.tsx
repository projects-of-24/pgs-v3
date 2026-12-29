import type { GuardianBoard, GuardianBoardCard } from "@/lib/guardian-portal";
import { TAG_COLORS, type TagColor } from "./rules";
import "./guardian-board.css";
import "./loopboard-tags.css";

/**
 * R1 · parent / guardian Loopboard: a static picture of the student's board.
 * Server-rendered, no buttons, no drag. Data comes only from guardian_student_board (safe subset):
 * titles, columns, due dates, checklist progress, document stage. No card text, comments or files.
 */

const DOC_LABEL: Record<GuardianBoardCard["doc_stage"], string> = {
  none: "",
  needed: "Document needed",
  in_review: "With mentor for review",
  changes_requested: "Being updated",
  approved: "Approved"
};

function dueLabel(due: string | null): string | null {
  if (!due) return null;
  const d = new Date(due);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function GuardianLoopboard({ board }: { board: GuardianBoard }) {
  const total = board.columns.reduce((n, c) => n + c.cards.length, 0);
  const done = board.columns.find((c) => c.key === "completed")?.cards.length ?? 0;
  return (
    <section className="lb-gb" aria-labelledby="lb-gb-title">
      <div className="lb-gb__head">
        <h2 id="lb-gb-title" className="lb-gb__title">Loopboard</h2>
        <p className="lb-gb__summary">
          {total ? `${done} of ${total} steps completed` : "The mentor hasn't added any steps yet."}
        </p>
        <p className="lb-gb__note">A read-only view of your student&apos;s plan. Their mentor updates it.</p>
      </div>
      {total ? (
        <div className="lb-gb__board">
          {board.columns.map((col) => (
            <div key={col.key} className="lb-gb__col">
              <h3 className="lb-gb__col-title">
                {col.title} <span className="lb-gb__count">{col.cards.length}</span>
              </h3>
              {col.cards.length ? (
                <ul className="lb-gb__cards">
                  {col.cards.map((card, i) => {
                    const due = dueLabel(card.due_at);
                    return (
                      <li key={`${col.key}-${i}`} className={`lb-gb__card lb-gb__card--${card.accent}`}>
                        {card.tags?.length ? (
                          <ul className="lb-tags" aria-label="Tags">
                            {card.tags.map((t) => (
                              <li key={t.name} className={`lb-tag lb-tag--${TAG_COLORS.includes(t.color as TagColor) ? t.color : "black"}`}>{t.name}</li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="lb-gb__card-title">{card.title}</p>
                        {card.check_total ? (
                          <p className="lb-gb__check">
                            <span className="lb-gb__bar" aria-hidden="true">
                              <span style={{ width: `${Math.round((card.check_done / card.check_total) * 100)}%` }} />
                            </span>
                            {card.check_done} of {card.check_total} done
                          </p>
                        ) : null}
                        {due || card.doc_stage !== "none" ? (
                          <p className="lb-gb__meta">
                            {due ? <span>Due {due}</span> : null}
                            {card.doc_stage !== "none" ? <span className={`lb-gb__doc lb-gb__doc--${card.doc_stage}`}>{DOC_LABEL[card.doc_stage]}</span> : null}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="lb-gb__empty">Nothing here yet.</p>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
