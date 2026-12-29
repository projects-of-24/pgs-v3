"use client";

import { useId, useState } from "react";
import { TAG_COLORS, type Tag, type TagColor } from "./rules";

const API = "/api/staff/loopboard/tags";
const MAX_ACTIVE = 16;
const MAX_NAME = 24;

type Row = { key: string; id: string | null; name: string; color: TagColor; active: boolean };
const toRow = (t: Tag): Row => ({ key: t.id, id: t.id, name: t.name, color: t.color, active: t.active });

/**
 * B5: edit the shared tag list, then save it in one go (the server re-checks every rule).
 * Tags are archived, never deleted, so cards keep the ones they have.
 */
export function TagsManager({ initial }: { initial: Tag[] }) {
  const [rows, setRows] = useState<Row[]>(initial.map(toRow));
  const [saved, setSaved] = useState<string>(JSON.stringify(initial.map(toRow)));
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<TagColor>("purple");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const activeCount = rows.filter((r) => r.active).length;
  const dirty = JSON.stringify(rows) !== saved;

  const update = (key: string, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (index: number, by: -1 | 1) =>
    setRows((all) => {
      const next = [...all];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row);
      return next;
    });

  const add = () => {
    const name = newName.trim();
    if (!name) return setMessage("Type a tag name first.");
    if (rows.some((r) => r.name.trim().toLowerCase() === name.toLowerCase())) return setMessage("A tag with that name is already in the list.");
    if (activeCount >= MAX_ACTIVE) return setMessage(`At most ${MAX_ACTIVE} tags can be active. Archive one first.`);
    setRows((all) => [...all, { key: `new-${Date.now()}`, id: null, name, color: newColor, active: true }]);
    setNewName("");
    setMessage(`Added "${name}". Save to keep it.`);
  };

  const save = async () => {
    setBusy(true);
    setMessage("Saving…");
    const res = await fetch(API, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags: rows.map((r) => ({ id: r.id, name: r.name.trim(), color: r.color, active: r.active })) })
    });
    const data = (await res.json().catch(() => ({}))) as { tags?: Tag[]; error?: string; message?: string };
    setBusy(false);
    if (res.ok && data.tags) {
      const next = data.tags.map(toRow);
      setRows(next);
      setSaved(JSON.stringify(next));
      setMessage("Saved. Boards show the new tags the next time they refresh.");
    } else {
      setMessage(data.error ?? data.message ?? "Unable to save the tags.");
    }
  };

  return (
    <div className="lb-tags-admin">
      <p className="lb-tpl__status" role="status">{message}</p>
      <p className="lb-muted">{activeCount} of {MAX_ACTIVE} active</p>
      <ol className="lb-tags-admin__list">
        {rows.map((r, i) => (
          <li key={r.key} className={`lb-tags-admin__row${r.active ? "" : " is-archived"}`}>
            <span className={`lb-tag lb-tag--${r.color}${r.active ? "" : " is-archived"}`} aria-hidden="true">{r.name.trim() || "…"}</span>
            <input
              id={`${id}-n-${r.key}`}
              value={r.name}
              maxLength={MAX_NAME}
              onChange={(e) => update(r.key, { name: e.target.value })}
              aria-label={`Name of tag ${i + 1}`}
            />
            <select value={r.color} onChange={(e) => update(r.key, { color: e.target.value as TagColor })} aria-label={`Colour of ${r.name || `tag ${i + 1}`}`}>
              {TAG_COLORS.map((c) => (
                <option key={c} value={c}>{c === "black" ? "grey" : c}</option>
              ))}
            </select>
            <label className="lb-tpl__check">
              <input
                type="checkbox"
                checked={r.active}
                disabled={!r.active && activeCount >= MAX_ACTIVE}
                onChange={(e) => update(r.key, { active: e.target.checked })}
              />{" "}
              Active
            </label>
            <span className="lb-tags-admin__order">
              <button type="button" className="lb-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${r.name} up`}>↑</button>
              <button type="button" className="lb-btn" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${r.name} down`}>↓</button>
            </span>
            {r.id === null ? (
              <button type="button" className="lb-btn" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>Remove</button>
            ) : null}
          </li>
        ))}
      </ol>

      <form
        className="lb-tpl__inline lb-tags-admin__add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label htmlFor={`${id}-new`}>New tag</label>
        <input id={`${id}-new`} value={newName} maxLength={MAX_NAME} onChange={(e) => setNewName(e.target.value)} />
        <label htmlFor={`${id}-newc`}>Colour</label>
        <select id={`${id}-newc`} value={newColor} onChange={(e) => setNewColor(e.target.value as TagColor)}>
          {TAG_COLORS.map((c) => (
            <option key={c} value={c}>{c === "black" ? "grey" : c}</option>
          ))}
        </select>
        <button type="submit" className="lb-btn">Add</button>
      </form>

      <div className="lb-tpl__row">
        <button type="button" className="lb-btn lb-btn--primary" disabled={busy || !dirty} onClick={save}>
          {busy ? "Saving…" : "Save tags"}
        </button>
        {dirty ? (
          <button type="button" className="lb-btn" disabled={busy} onClick={() => { setRows(JSON.parse(saved) as Row[]); setMessage("Changes undone."); }}>
            Undo changes
          </button>
        ) : null}
      </div>
    </div>
  );
}
