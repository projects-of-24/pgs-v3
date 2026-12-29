"use client";

import { useId, useState } from "react";
import { CARD_ACCENTS, type CardAccent } from "./rules";
import type { Template, TemplateCard } from "./templates-server";

const API = "/api/staff/loopboard/templates";

type CardDraft = { title: string; details: string; accent: CardAccent; needsDocument: boolean; checklist: string };
const EMPTY: CardDraft = { title: "", details: "", accent: "none", needsDocument: false, checklist: "" };

function CardForm({ initial, submitLabel, onSubmit, onCancel }: { initial: CardDraft; submitLabel: string; onSubmit: (d: CardDraft) => Promise<boolean>; onCancel?: () => void }) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <form
      className="lb-tpl__form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await onSubmit(d);
        setBusy(false);
        if (ok && !onCancel) setD(EMPTY);
      }}
    >
      <label htmlFor={`${id}-t`}>Card title</label>
      <input id={`${id}-t`} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} required maxLength={255} />
      <label htmlFor={`${id}-d`}>Details</label>
      <textarea id={`${id}-d`} rows={2} value={d.details} onChange={(e) => setD({ ...d, details: e.target.value })} maxLength={6000} />
      <label htmlFor={`${id}-c`}>Checklist (one item per line)</label>
      <textarea id={`${id}-c`} rows={3} value={d.checklist} onChange={(e) => setD({ ...d, checklist: e.target.value })} />
      <div className="lb-tpl__inline">
        <label htmlFor={`${id}-a`}>Colour</label>
        <select id={`${id}-a`} value={d.accent} onChange={(e) => setD({ ...d, accent: e.target.value as CardAccent })}>
          {CARD_ACCENTS.map((a) => (
            <option key={a} value={a}>{a === "none" ? "white" : a}</option>
          ))}
        </select>
        <label className="lb-tpl__check">
          <input type="checkbox" checked={d.needsDocument} onChange={(e) => setD({ ...d, needsDocument: e.target.checked })} /> Needs a document
        </label>
      </div>
      <div className="lb-tpl__row">
        <button type="submit" className="lb-btn lb-btn--primary" disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
        {onCancel ? <button type="button" className="lb-btn" onClick={onCancel}>Cancel</button> : null}
      </div>
    </form>
  );
}

const toDraft = (c: TemplateCard): CardDraft => ({ title: c.title, details: c.details, accent: c.accent, needsDocument: c.needsDocument, checklist: c.checklist.join("\n") });

export function TemplatesManager({ initial, canManage }: { initial: Template[]; canManage: boolean }) {
  const [templates, setTemplates] = useState(initial);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const id = useId();

  async function send(payload: Record<string, unknown>): Promise<boolean> {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; templates?: Template[]; error?: string; message?: string };
    if (data.templates) setTemplates(data.templates);
    setMessage(res.ok ? "Saved." : data.error ?? data.message ?? "Unable to save.");
    return res.ok;
  }

  return (
    <div className="lb-tpl__body">
      <p className="lb-tpl__status" role="status">{message}</p>
      {canManage ? (
        <form
          className="lb-tpl__new"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await send({ action: "create", name: newName, description: newDesc })) {
              setNewName("");
              setNewDesc("");
            }
          }}
        >
          <h2 className="lb-tpl__h2">New template</h2>
          <label htmlFor={`${id}-n`}>Name</label>
          <input id={`${id}-n`} value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={120} placeholder="UK undergraduate" />
          <label htmlFor={`${id}-ds`}>Description (optional)</label>
          <input id={`${id}-ds`} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} maxLength={500} />
          <div className="lb-tpl__row"><button type="submit" className="lb-btn lb-btn--primary">Create template</button></div>
        </form>
      ) : null}

      {templates.length === 0 ? <p className="lb-tpl__empty">No templates yet.{canManage ? "" : " A super admin can create them."}</p> : null}

      {templates.map((t) => (
        <section key={t.id} className={`lb-tpl__card${t.archived ? " is-archived" : ""}`} aria-labelledby={`tpl-${t.id}`}>
          <header className="lb-tpl__head">
            {renaming === t.id ? (
              <form
                className="lb-tpl__form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  if (await send({ action: "rename", templateId: t.id, name: f.get("name"), description: f.get("description") })) setRenaming(null);
                }}
              >
                <label htmlFor={`rn-${t.id}`}>Name</label>
                <input id={`rn-${t.id}`} name="name" defaultValue={t.name} required maxLength={120} />
                <label htmlFor={`rd-${t.id}`}>Description</label>
                <input id={`rd-${t.id}`} name="description" defaultValue={t.description} maxLength={500} />
                <div className="lb-tpl__row">
                  <button type="submit" className="lb-btn lb-btn--primary">Save</button>
                  <button type="button" className="lb-btn" onClick={() => setRenaming(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <div>
                <h2 id={`tpl-${t.id}`} className="lb-tpl__h2">
                  {t.name} <span className="lb-tpl__count">{t.cards.length} {t.cards.length === 1 ? "card" : "cards"}</span>
                  {t.archived ? <span className="lb-tpl__pill">Archived</span> : null}
                </h2>
                {t.description ? <p className="lb-tpl__desc">{t.description}</p> : null}
              </div>
            )}
            {canManage && renaming !== t.id ? (
              <div className="lb-tpl__row">
                <button type="button" className="lb-btn" onClick={() => setRenaming(t.id)}>Rename</button>
                <button type="button" className="lb-btn" onClick={() => send({ action: t.archived ? "restore" : "archive", templateId: t.id })}>
                  {t.archived ? "Restore" : "Archive"}
                </button>
              </div>
            ) : null}
          </header>

          <ol className="lb-tpl__cards">
            {t.cards.map((c, i) => (
              <li key={c.id} className="lb-tpl__item">
                {editing === c.id ? (
                  <CardForm
                    initial={toDraft(c)}
                    submitLabel="Save card"
                    onCancel={() => setEditing(null)}
                    onSubmit={async (d) => {
                      const ok = await send({ action: "card-save", templateId: t.id, cardId: c.id, ...d });
                      if (ok) setEditing(null);
                      return ok;
                    }}
                  />
                ) : (
                  <>
                    <div className="lb-tpl__item-main">
                      <span className={`lb-tpl__swatch lb-tpl__swatch--${c.accent}`} aria-hidden="true" />
                      <div>
                        <p className="lb-tpl__item-title">{c.title}</p>
                        <p className="lb-tpl__item-meta">
                          {[c.needsDocument ? "Needs a document" : null, c.checklist.length ? `${c.checklist.length}-item checklist` : null, c.details ? "Has details" : null]
                            .filter(Boolean)
                            .join(" · ") || "Title only"}
                        </p>
                      </div>
                    </div>
                    {canManage ? (
                      <div className="lb-tpl__row">
                        <button type="button" className="lb-btn" disabled={i === 0} onClick={() => send({ action: "card-move", templateId: t.id, cardId: c.id, direction: "up" })}>
                          ↑<span className="lb-sr"> Move {c.title} up</span>
                        </button>
                        <button type="button" className="lb-btn" disabled={i === t.cards.length - 1} onClick={() => send({ action: "card-move", templateId: t.id, cardId: c.id, direction: "down" })}>
                          ↓<span className="lb-sr"> Move {c.title} down</span>
                        </button>
                        <button type="button" className="lb-btn" onClick={() => setEditing(c.id)}>Edit<span className="lb-sr"> {c.title}</span></button>
                        <button type="button" className="lb-btn" onClick={() => send({ action: "card-remove", templateId: t.id, cardId: c.id })}>Remove<span className="lb-sr"> {c.title}</span></button>
                      </div>
                    ) : null}
                  </>
                )}
              </li>
            ))}
          </ol>
          {canManage && !t.archived ? (
            <details className="lb-tpl__add">
              <summary>+ Add a card</summary>
              <CardForm initial={EMPTY} submitLabel="Add card" onSubmit={(d) => send({ action: "card-add", templateId: t.id, ...d })} />
            </details>
          ) : null}
        </section>
      ))}
    </div>
  );
}
