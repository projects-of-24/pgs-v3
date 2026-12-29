"use client";

import { useId, useState } from "react";
import type { SnippetKind } from "./rules";

const API = "/api/staff/loopboard/quick-replies";
const MAX_LINES = 12;
const MAX_LENGTH = 160;
const MAX_PLAN = 120;

const LISTS: Array<{ kind: SnippetKind; title: string; help: string; max?: number }> = [
  { kind: "reply_staff", title: "Staff replies", help: "Mentors and fellows see these under the reply box on a card." },
  { kind: "reply_student", title: "Student replies", help: "Students see these under the reply box on a card." },
  { kind: "helper", title: "Reasons for asking a colleague to help", help: "Shown under “Why” when a mentor asks a super admin to let a colleague help on a board." },
  { kind: "plan_when", title: "Plan: when", help: "Students tap these under “When” in My plan on a card.", max: MAX_PLAN },
  { kind: "plan_where", title: "Plan: where", help: "Students tap these under “Where” in My plan on a card.", max: MAX_PLAN }
];

function ListEditor({ kind, title, help, initial, max = MAX_LENGTH }: { kind: SnippetKind; title: string; help: string; initial: string[]; max?: number }) {
  const [text, setText] = useState(initial.join("\n"));
  const [saved, setSaved] = useState(initial.join("\n"));
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const tooLong = lines.filter((l) => l.length > max).length;
  const problem = lines.length > MAX_LINES ? `${lines.length} lines: at most ${MAX_LINES}.` : tooLong ? `${tooLong} line${tooLong > 1 ? "s are" : " is"} over ${max} characters.` : "";

  return (
    <section className="lb-qr__list" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}>{title}</h3>
      <p className="lb-muted" id={`${id}-help`}>{help} One per line, up to {MAX_LINES}, each {max} characters or fewer.</p>
      <label className="lb-sr" htmlFor={`${id}-t`}>{title}, one per line</label>
      <textarea id={`${id}-t`} rows={Math.max(4, Math.min(MAX_LINES, lines.length + 1))} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-help ${id}-n`} />
      <p className={`lb-muted${problem ? " lb-qr__bad" : ""}`} id={`${id}-n`}>{problem || `${lines.length} of ${MAX_LINES}`}</p>
      <div className="lb-tpl__row">
        <button
          type="button"
          className="lb-btn lb-btn--primary"
          disabled={busy || Boolean(problem) || text === saved}
          onClick={async () => {
            setBusy(true);
            setMessage("Saving…");
            const res = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, lines }) });
            const data = (await res.json().catch(() => ({}))) as { lists?: Record<SnippetKind, string[]>; error?: string; message?: string };
            setBusy(false);
            if (res.ok && data.lists) {
              const next = data.lists[kind].join("\n");
              setText(next);
              setSaved(next);
              setMessage("Saved.");
            } else {
              setMessage(data.error ?? data.message ?? "Unable to save.");
            }
          }}
        >
          {busy ? "Saving…" : `Save ${title.toLowerCase()}`}
        </button>
      </div>
      <p className="lb-tpl__status" role="status">{message}</p>
    </section>
  );
}

/** B6/B8: edit the quick-reply and plan lists. Each list saves on its own. */
export function QuickRepliesManager({ initial }: { initial: Record<SnippetKind, string[]> }) {
  return (
    <div className="lb-qr">
      {LISTS.map((l) => (
        <ListEditor key={l.kind} kind={l.kind} title={l.title} help={l.help} max={l.max} initial={initial[l.kind] ?? []} />
      ))}
    </div>
  );
}
