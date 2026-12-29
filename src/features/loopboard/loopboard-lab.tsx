"use client";

/**
 * LB-LAB client — Loopboard board + card drawer + #docsFromLoopboard mirror.
 * Same rules file as the server (rules.ts): the UI uses it to grey out blocked
 * columns and move optimistically; the server re-checks every action.
 */
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  canMove,
  CARD_ACCENTS,
  cardDocState,
  cardsIn,
  COLUMN_TITLES,
  latestDoc,
  moveCard,
  type AccessPerson,
  type Actor,
  type Board,
  type Card,
  type CheckItem,
  type CardAccent,
  type CardDocState,
  type Column,
  type ColumnKey,
  type DocStatus,
  type DocVersion,
  type Mentionable,
  type Role,
  type Tag,
  MAX_CARD_TAGS,
  MAX_PLAN_LENGTH
} from "./rules";
import "./loopboard-lab.css";
import "./loopboard-tags.css";
import { CardMarkdown } from "./markdown";
import type { TemplateOption } from "./templates-server";
import { createStudentDocumentStorageClient, uploadStudentDocument } from "@/features/upload-your-docs/upload-document";

/** LB-5: how often an open, visible board checks for changes made by the other person. */
const REFRESH_MS = 8000;

const LAB_API = "/api/preview/loopboard";
/** Which API the board talks to: the in-memory lab, or the real student / staff Loopboard route (LB-4). */
const ApiContext = createContext(LAB_API);
/** B5: the shared tag list sent with the board (active tags + archived ones still on cards). */
const NO_TAGS: Tag[] = [];
const TagsContext = createContext<Tag[]>(NO_TAGS);

/**
 * B6: ready-made lines. A tap adds the line to the end of the box and puts the cursor after it;
 * nothing is sent until the person presses Reply, so they can still edit it.
 */
function QuickPicks({ label, lines, targetId, value, onChange, joiner = " ", replace = false, groupLabel }: { label: string; groupLabel?: string; lines?: string[]; targetId: string; value: string; onChange: (next: string) => void; joiner?: string; replace?: boolean }) {
  if (!lines?.length) return null;
  return (
    <div className="lb-quick" role="group" aria-label={groupLabel ?? label}>
      <span className="lb-quick__label" aria-hidden="true">{label}</span>
      {lines.map((line) => (
        <button
          key={line}
          type="button"
          className="lb-quick__btn"
          onClick={() => {
            const base = value.replace(/\s+$/, "");
            const next = replace || !base ? line : `${base}${joiner}${line}`;
            onChange(next);
            requestAnimationFrame(() => {
              const box = document.getElementById(targetId) as HTMLTextAreaElement | HTMLInputElement | null;
              if (!box) return;
              box.focus();
              box.setSelectionRange(next.length, next.length);
            });
          }}
        >
          {line}
        </button>
      ))}
    </div>
  );
}

/** B5: read-only tag pills, in list order. */
function TagPills({ ids }: { ids?: string[] }) {
  const all = useContext(TagsContext);
  const shown = (ids ?? []).map((id) => all.find((t) => t.id === id)).filter((t): t is Tag => Boolean(t));
  if (!shown.length) return null;
  return (
    <ul className="lb-tags" aria-label="Tags">
      {shown.map((t) => (
        <li key={t.id} className={`lb-tag lb-tag--${t.color}${t.active ? "" : " is-archived"}`}>
          {t.name}
          {t.active ? null : <span className="lb-sr"> (archived)</span>}
        </li>
      ))}
    </ul>
  );
}

/** B5: one-tap tag buttons in the card panel. Shows the tap at once; the saved board replaces it. */
function TagPicker({ card, onTags }: { card: Card; onTags: (ids: string[]) => Promise<boolean> }) {
  const all = useContext(TagsContext);
  const saved = card.tags ?? [];
  const [pending, setPending] = useState<{ base: string[]; ids: string[] } | null>(null);
  const ids = pending && pending.base === saved ? pending.ids : saved;
  const [busy, setBusy] = useState(false);
  const hintId = useId();
  // Active tags, plus archived tags still on this card (they can be removed, not added).
  const choices = all.filter((t) => t.active || ids.includes(t.id));
  const full = ids.length >= MAX_CARD_TAGS;
  const toggle = async (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setPending({ base: saved, ids: next });
    setBusy(true);
    const ok = await onTags(next);
    setBusy(false);
    if (!ok) setPending(null);
  };
  return (
    <>
      <div className="lb-tagpick" role="group" aria-label="Tags" aria-describedby={hintId}>
        {choices.map((t) => {
          const on = ids.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              className={`lb-tag lb-tag--${t.color} lb-tagpick__btn${t.active ? "" : " is-archived"}`}
              aria-pressed={on}
              disabled={busy || (!on && (full || !t.active))}
              onClick={() => toggle(t.id)}
            >
              <span aria-hidden="true">{on ? "✓ " : ""}</span>
              {t.name}
              {t.active ? null : <span className="lb-sr"> (archived)</span>}
            </button>
          );
        })}
      </div>
      <p id={hintId} className="lb-muted">
        Tap to add or remove · {ids.length} of {MAX_CARD_TAGS}
        {full ? " · remove one to add another" : ""}
      </p>
    </>
  );
}
const ACTORS: Record<Role, Actor> = {
  student: { role: "student", name: "Student (lab)" },
  mentor: { role: "mentor", name: "Mentor (lab)" }
};

const STATE_LABEL: Record<CardDocState, string> = {
  none: "",
  needed: "Doc needed",
  in_review: "In review",
  changes_requested: "Changes requested",
  approved: "Approved"
};

const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  in_review: "In review",
  approved: "Approved",
  rejected: "Changes requested"
};

const fileUrl = (api: string, doc: DocVersion) => `${api}?file=${encodeURIComponent(doc.id)}`;

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* ───────────────────────── Thumbnail ───────────────────────── */

function DocThumb({ doc, size }: { doc: DocVersion; size: "card" | "drawer" }) {
  const url = fileUrl(useContext(ApiContext), doc);
  if (doc.mime.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`lb-thumb lb-thumb--${size}`} src={url} alt={`Preview of ${doc.fileName}`} />;
  }
  if (doc.mime.startsWith("video/")) {
    return (
      <video
        className={`lb-thumb lb-thumb--${size}`}
        src={`${url}#t=0.1`}
        muted
        playsInline
        preload="metadata"
        controls={size === "drawer"}
        aria-label={`Video ${doc.fileName}`}
      />
    );
  }
  if (doc.mime === "application/pdf") {
    return (
      <div className={`lb-thumb lb-thumb--${size} lb-thumb--pdf`}>
        <iframe src={`${url}#toolbar=0&navpanes=0&page=1`} title={`PDF preview of ${doc.fileName}`} tabIndex={-1} />
      </div>
    );
  }
  return (
    <div className={`lb-thumb lb-thumb--${size} lb-thumb--file`} role="img" aria-label={`Word document ${doc.fileName}`}>
      <span className="lb-thumb__ext">DOC</span>
      <span className="lb-thumb__name">{doc.fileName}</span>
    </div>
  );
}

/* ───────────────────────── Card ───────────────────────── */

function StatePill({ state }: { state: CardDocState }) {
  if (state === "none") return null;
  return <span className={`lb-pill lb-pill--${state}`}>{STATE_LABEL[state]}</span>;
}

function CheckProgress({ items }: { items: CheckItem[] }) {
  const doneCount = items.filter((i) => i.done).length;
  return (
    <div className="lb-check-bar">
      <span className="lb-check-bar__track" aria-hidden="true">
        <span className="lb-check-bar__fill" style={{ width: `${Math.round((doneCount / items.length) * 100)}%` }} />
      </span>
      <span className="lb-check-bar__label">
        {doneCount}/{items.length}
        <span className="lb-sr"> checklist items done</span>
      </span>
    </div>
  );
}

const STATUS_LABEL: Record<NonNullable<Card["status"]>, string> = {
  draft: "Draft · only staff see this",
  suggested: "Suggested · waiting for mentor"
};

function CardFace({ card, onOpen, arrived }: { card: Card; onOpen?: () => void; arrived?: boolean }) {
  const doc = latestDoc(card);
  const state = cardDocState(card);
  const comments = card.timeline.filter((t) => t.kind === "comment" || t.kind === "review").length;
  return (
    <article className={`lb-card lb-card--${card.accent}${arrived ? " is-arrived" : ""}${card.status ? ` is-${card.status}` : ""}`}>
      {card.status ? <span className={`lb-status lb-status--${card.status}`}>{STATUS_LABEL[card.status]}</span> : null}
      {card.important ? <span className="lb-card__badge">Important</span> : null}
      {doc && !doc.locked ? <DocThumb doc={doc} size="card" /> : null}
      <TagPills ids={card.tags} />
      <h3 className="lb-card__title">{card.title}</h3>
      {card.waitsOn && !card.waitsOn.done ? (
        <p className="lb-lock"><span aria-hidden="true">🔒 </span>Locked · finish “{card.waitsOn.title}” first</p>
      ) : null}
      {card.body ? <p className="lb-card__body"><CardMarkdown text={card.body} compact /></p> : null}
      {card.checklist?.length ? <CheckProgress items={card.checklist} /> : null}
      <div className="lb-card__foot">
        <StatePill state={state} />
        {card.docs.length ? <span className="lb-card__meta">📎 v{card.docs.length}</span> : null}
        {comments ? <span className="lb-card__meta">💬 {comments}</span> : null}
        {onOpen ? (
          <button
            type="button"
            className="lb-card__open"
            onClick={onOpen}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            Open<span className="lb-sr"> card {card.title}</span>
          </button>
        ) : null}
      </div>
    </article>
  );
}

function SortableCard({ card, onOpen, arrived, readOnly }: { card: Card; onOpen: () => void; arrived: boolean; readOnly?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.id, disabled: readOnly });
  if (readOnly) {
    // R2b view-only: a plain list item. dnd-kit's attributes would add aria-disabled, which also disables "Open".
    return (
      <li ref={setNodeRef} className="lb-slot">
        <CardFace card={card} onOpen={onOpen} arrived={arrived} />
      </li>
    );
  }
  return (
    <li
      ref={setNodeRef}
      className={`lb-slot${isDragging ? " is-dragging" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-roledescription="draggable card"
      aria-label={`${card.title}. Press space to pick up, arrows to move, space to drop.`}
    >
      <CardFace card={card} onOpen={onOpen} arrived={arrived} />
    </li>
  );
}

/* ───────────────────────── Column ───────────────────────── */

type AddInput = { title: string; body: string; accent: CardAccent; important: boolean; needsDoc: boolean; draft?: boolean };

function AddCardForm({ onAdd, onClose, canDraft, canDoc = true }: { onAdd: (input: AddInput) => Promise<boolean>; onClose: () => void; canDraft: boolean; canDoc?: boolean }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [accent, setAccent] = useState<CardAccent>("none");
  const [important, setImportant] = useState(false);
  const [needsDoc, setNeedsDoc] = useState(canDoc);
  const [draft, setDraft] = useState(false);
  const id = useId();
  return (
    <form
      className="lb-add"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onAdd({ title, body, accent, important, needsDoc, ...(draft ? { draft: true } : {}) })) onClose();
      }}
    >
      <label htmlFor={`${id}-t`}>Title</label>
      <input id={`${id}-t`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={255} autoFocus />
      <label htmlFor={`${id}-b`}>Details</label>
      <textarea id={`${id}-b`} value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={6000} aria-describedby={`${id}-bh`} />
      <p id={`${id}-bh`} className="lb-muted">Formatting: {MD_HINT}</p>
      <label htmlFor={`${id}-a`}>Colour</label>
      <select id={`${id}-a`} value={accent} onChange={(e) => setAccent(e.target.value as CardAccent)}>
        {CARD_ACCENTS.map((a) => (
          <option key={a} value={a}>{a === "none" ? "white" : a}</option>
        ))}
      </select>
      {canDraft ? (
        <label className="lb-check"><input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} /> Save as draft (only staff see it)</label>
      ) : null}
      {canDoc ? (
        <label className="lb-check">
          <input type="checkbox" checked={needsDoc} onChange={(e) => setNeedsDoc(e.target.checked)} /> Needs a document
          {draft && needsDoc ? <span className="lb-muted"> · asked when you publish</span> : null}
        </label>
      ) : (
        <p className="lb-muted">Only the student&rsquo;s mentor can ask for a document on a card.</p>
      )}
      <label className="lb-check"><input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} /> Important</label>
      <div className="lb-add__row">
        <button type="submit" className="lb-btn lb-btn--primary">{draft ? "Save draft" : "Add card"}</button>
        <button type="button" className="lb-btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function SuggestForm({ onSuggest, onClose }: { onSuggest: (input: { title: string; body: string }) => Promise<boolean>; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <form
      className="lb-add"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await onSuggest({ title, body });
        setBusy(false);
        if (ok) onClose();
      }}
    >
      <p className="lb-muted">Your mentor will see it and accept or decline.</p>
      <label htmlFor={`${id}-t`}>What do you want to add?</label>
      <input id={`${id}-t`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={255} autoFocus />
      <label htmlFor={`${id}-b`}>Why or when (optional)</label>
      <textarea id={`${id}-b`} value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} aria-describedby={`${id}-bh`} />
      <p id={`${id}-bh`} className="lb-muted">Formatting: {MD_HINT}</p>
      <div className="lb-add__row">
        <button type="submit" className="lb-btn lb-btn--primary" disabled={busy}>{busy ? "Sending…" : "Send suggestion"}</button>
        <button type="button" className="lb-btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function ApplyTemplate({ templates, onApply }: { templates: TemplateOption[]; onApply: (templateId: string) => Promise<boolean> }) {
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  if (!templates.length) {
    return <p className="lb-muted lb-apply__none">No templates yet. <a href="/workspace/loopboard/templates">Templates</a></p>;
  }
  return (
    <form
      className="lb-apply"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!pick) return;
        setBusy(true);
        if (await onApply(pick)) setPick("");
        setBusy(false);
      }}
    >
      <label htmlFor={`${id}-tpl`}>Apply a template <span className="lb-muted">(cards arrive as drafts)</span></label>
      <select id={`${id}-tpl`} value={pick} onChange={(e) => setPick(e.target.value)} required>
        <option value="">Choose…</option>
        {templates.map((t) => (
          <option key={t.id} value={t.id}>{t.name} · {t.cardCount} {t.cardCount === 1 ? "card" : "cards"}</option>
        ))}
      </select>
      <button type="submit" className="lb-btn" disabled={busy || !pick}>{busy ? "Applying…" : "Apply"}</button>
    </form>
  );
}

function BoardColumn({
  column,
  cards,
  role,
  blocked,
  arrived,
  onOpen,
  onRule,
  onAdd,
  onSuggest,
  templates,
  onApplyTemplate,
  fellow
}: {
  column: Column;
  cards: Card[];
  role: Role;
  /** R2b: a fellow mentor (view = read only; edit = no column rules, no document slots). */
  fellow?: "view" | "edit";
  blocked: boolean;
  arrived: Set<string>;
  onOpen: (id: string) => void;
  onRule: (key: ColumnKey, value: boolean) => void;
  onAdd: (input: AddInput) => Promise<boolean>;
  /** B3, live board only: the student proposes a card. */
  onSuggest?: (input: { title: string; body: string }) => Promise<boolean>;
  templates?: TemplateOption[];
  onApplyTemplate?: (templateId: string) => Promise<boolean>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${column.key}` });
  const [adding, setAdding] = useState(false);
  const headingId = `lb-col-${column.key}`;
  return (
    <section
      ref={setNodeRef}
      className={`lb-col${blocked ? " is-blocked" : ""}${isOver && !blocked ? " is-over" : ""}`}
      aria-labelledby={headingId}
    >
      <header className="lb-col__head">
        <h2 id={headingId} className="lb-col__title">
          {column.title} <span className="lb-col__count">{cards.length}</span>
        </h2>
        {role === "mentor" && fellow ? (
          <span className="lb-rule lb-rule--locked">Student can move: {column.studentCanDrop ? "On" : "Off"}</span>
        ) : role === "mentor" ? (
          <button
            type="button"
            className={`lb-rule${column.studentCanDrop ? " is-on" : ""}`}
            aria-pressed={column.studentCanDrop}
            onClick={() => onRule(column.key, !column.studentCanDrop)}
          >
            Student can move: {column.studentCanDrop ? "On" : "Off"}
          </button>
        ) : !column.studentCanDrop ? (
          <span className="lb-rule lb-rule--locked">🔒 Mentor only</span>
        ) : null}
      </header>
      {blocked ? <p className="lb-col__blocked" aria-hidden="true">🚫 Mentor only</p> : null}
      <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <ul className="lb-col__list">
          {cards.map((card) => (
            <SortableCard key={card.id} card={card} arrived={arrived.has(card.id)} onOpen={() => onOpen(card.id)} readOnly={fellow === "view"} />
          ))}
        </ul>
      </SortableContext>
      {role === "mentor" && fellow !== "view" && column.key === "journey_map" ? (
        adding ? (
          <AddCardForm onAdd={onAdd} onClose={() => setAdding(false)} canDraft={Boolean(onSuggest)} canDoc={!fellow} />
        ) : (
          <button type="button" className="lb-btn lb-btn--ghost" onClick={() => setAdding(true)}>+ Add card</button>
        )
      ) : null}
      {role === "mentor" && fellow !== "view" && column.key === "journey_map" && onApplyTemplate && templates ? (
        <ApplyTemplate templates={templates} onApply={onApplyTemplate} />
      ) : null}
      {role === "student" && onSuggest && column.key === "journey_map" ? (
        adding ? (
          <SuggestForm onSuggest={onSuggest} onClose={() => setAdding(false)} />
        ) : (
          <button type="button" className="lb-btn lb-btn--ghost" onClick={() => setAdding(true)}>+ Suggest a card</button>
        )
      ) : null}
    </section>
  );
}

/* ───────────────────────── Mentions (R3) ───────────────────────── */

/** B10: the formatting people can use in card text and replies. */
const MD_HINT = "**bold**, *italic*, - list, [link](https://…)";

/** Text before the caret ends in "@query" → the query (may hold spaces, as in a full name), else null. */
function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^@\n]{0,40})$/.exec(before);
  return match ? { start: caret - match[2].length - 1, query: match[2] } : null;
}

/**
 * R3 reply box: type @ to pick someone from the people this board allows. Only picked ids are sent;
 * typing "@name" by hand mentions nobody. Combobox pattern: arrows to move, Enter to pick, Escape to close.
 */
function MentionComposer({
  id,
  value,
  onChange,
  picks,
  onPick,
  placeholder,
  loadPeople
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  picks: Mentionable[];
  onPick: (person: Mentionable) => void;
  placeholder: string;
  loadPeople: () => Promise<Mentionable[]>;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [people, setPeople] = useState<Mentionable[] | null>(null);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const listId = `${id}-mentions`;
  // Where the caret goes after a pick: set in the same commit as the new text, before the next keystroke.
  const caretAfter = useRef<number | null>(null);
  // Closing on blur waits a moment (so a click on an option still lands); typing again cancels it.
  const blurTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(blurTimer.current), []);
  useLayoutEffect(() => {
    if (caretAfter.current === null || !ref.current) return;
    ref.current.focus();
    ref.current.setSelectionRange(caretAfter.current, caretAfter.current);
    caretAfter.current = null;
  }, [value]);

  const options = useMemo(() => {
    if (!query || !people) return [];
    const q = query.query.toLowerCase();
    return people
      .filter((p) => !picks.some((x) => x.id === p.id))
      // "@pri" matches any word of a name; "@priya d" matches the full name from the start.
      .filter((p) => !q || p.name.toLowerCase().startsWith(q) || (!q.includes(" ") && p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q))))
      .slice(0, 8);
  }, [people, picks, query]);
  const open = Boolean(query && options.length);

  const sync = async (text: string, caret: number) => {
    window.clearTimeout(blurTimer.current);
    const next = mentionQuery(text, caret);
    setQuery(next);
    setActive(0);
    if (next && people === null) setPeople(await loadPeople());
  };

  const choose = (person: Mentionable) => {
    if (!query) return;
    const caret = ref.current?.selectionStart ?? value.length;
    const insert = `@${person.name} `;
    const next = value.slice(0, query.start) + insert + value.slice(caret);
    onChange(next);
    onPick(person);
    setQuery(null);
    caretAfter.current = query.start + insert.length;
  };

  return (
    <div className="lb-mention-box">
      <textarea
        ref={ref}
        id={id}
        rows={2}
        value={value}
        maxLength={4000}
        required
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          onChange(e.target.value);
          void sync(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onClick={(e) => void sync(value, e.currentTarget.selectionStart ?? value.length)}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % options.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length); }
          else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(options[active]); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setQuery(null); }
        }}
        onFocus={() => window.clearTimeout(blurTimer.current)}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => setQuery(null), 150);
        }}
      />
      <p id={`${id}-hint`} className="lb-muted lb-mention-hint">Type @ to mention someone · {MD_HINT}</p>
      <ul id={listId} role="listbox" className="lb-mention-list" hidden={!open} aria-label="People you can mention">
        {options.map((p, i) => (
          <li
            key={p.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className={i === active ? "is-active" : undefined}
            onMouseDown={(e) => { e.preventDefault(); choose(p); }}
          >
            {p.name}
            {p.canSee ? null : <span className="lb-muted"> · can&rsquo;t see this board yet</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────────────────── Drawer ───────────────────────── */

const TIMELINE_ICON: Record<string, string> = { created: "✦", move: "→", upload: "📎", review: "✓", comment: "💬" };

/**
 * B8 (owner mockup): when and where the student will do this card. Only the student writes it;
 * staff see it read-only. Taps fill a field; nothing is saved until "Save plan".
 */
function PlanSection({ card, idBase, onPlan, picks }: { card: Card; idBase: string; onPlan?: (when: string, where: string) => Promise<boolean>; picks?: { when: string[]; where: string[] } }) {
  const [when, setWhen] = useState(card.plan?.when ?? "");
  const [where, setWhere] = useState(card.plan?.where ?? "");
  const [busy, setBusy] = useState(false);
  const changed = when.trim() !== (card.plan?.when ?? "") || where.trim() !== (card.plan?.where ?? "");
  const note = <p className="lb-muted">When and where the student will do this. Written plans like this raise follow-through (Gollwitzer &amp; Sheeran, 2006).</p>;
  if (!onPlan) {
    return (
      <section className="lb-drawer__section" aria-label="Student’s plan">
        <h3>Student’s plan</h3>
        {note}
        {card.plan ? (
          <dl className="lb-plan__read">
            <div><dt>When</dt><dd>{card.plan.when || "Not set"}</dd></div>
            <div><dt>Where</dt><dd>{card.plan.where || "Not set"}</dd></div>
          </dl>
        ) : (
          <p className="lb-muted">No plan yet.</p>
        )}
      </section>
    );
  }
  return (
    <section className="lb-drawer__section" aria-label="My plan">
      <h3>My plan</h3>
      {note}
      <form
        className="lb-plan"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!changed) return;
          setBusy(true);
          await onPlan(when.trim(), where.trim());
          setBusy(false);
        }}
      >
        <div className="lb-plan__field">
          <label htmlFor={`${idBase}-pw`}>When</label>
          <QuickPicks label="Quick picks" groupLabel="Quick picks for when" lines={picks?.when} targetId={`${idBase}-pw`} value={when} onChange={setWhen} replace />
          <input id={`${idBase}-pw`} value={when} onChange={(e) => setWhen(e.target.value)} maxLength={MAX_PLAN_LENGTH} placeholder="Tap one above or type" />
        </div>
        <div className="lb-plan__field">
          <label htmlFor={`${idBase}-pl`}>Where</label>
          <QuickPicks label="Quick picks" groupLabel="Quick picks for where" lines={picks?.where} targetId={`${idBase}-pl`} value={where} onChange={setWhere} replace />
          <input id={`${idBase}-pl`} value={where} onChange={(e) => setWhere(e.target.value)} maxLength={MAX_PLAN_LENGTH} placeholder="Tap one above or type" />
        </div>
        <button type="submit" className="lb-btn lb-btn--primary" disabled={busy || !changed}>{busy ? "Saving…" : "Save plan"}</button>
      </form>
    </section>
  );
}

function CardDrawer({
  card,
  role,
  onClose,
  onUpload,
  onReview,
  onComment,
  onCheck,
  onCardAction,
  onTags,
  quickReplies,
  lockChoices,
  onPrerequisite,
  onPlan,
  planPicks,
  showPlan,
  fellow,
  manageAccess,
  onAskAccess,
  loadMentionable
}: {
  card: Card;
  role: Role;
  /** R3: may ask a super admin for access for someone mentioned who can't see the board (D6). */
  manageAccess?: boolean;
  onAskAccess?: (person: { id: string; name: string }) => Promise<boolean>;
  /** R3, live board only: people this signed-in person may @mention. */
  loadMentionable?: () => Promise<Mentionable[]>;
  /** R2b: view = read only; edit = everything except document reviews (D1). */
  fellow?: "view" | "edit";
  onClose: () => void;
  onUpload: (file: File) => Promise<boolean>;
  onReview: (decision: "approve" | "reject", note: string) => Promise<boolean>;
  onComment: (body: string, staffOnly: boolean, mentionIds: string[]) => Promise<{ ok: boolean; waiting?: Array<{ id: string; name: string }> }>;
  /** B1: live board only; the in-memory lab has no checklist. */
  onCheck?: (payload: Record<string, unknown>) => Promise<boolean>;
  /** B3/B4: publish / accept / decline / withdraw (live board only). */
  onCardAction?: (action: "publish" | "accept" | "decline" | "withdraw" | "delete-draft") => Promise<boolean>;
  /** B5: set only for people who may tag this card (live board only). */
  onTags?: (ids: string[]) => Promise<boolean>;
  /** B6: the quick replies for this person's role. */
  quickReplies?: string[];
  /** B7: live cards this one may wait on, and the setter (staff with edit rights, live board only). */
  lockChoices?: Array<{ id: string; title: string }>;
  onPrerequisite?: (prerequisiteId: string | null) => Promise<boolean>;
  /** B8: the student saves their plan (student only); staff get showPlan to read it. */
  onPlan?: (when: string, where: string) => Promise<boolean>;
  planPicks?: { when: string[]; where: string[] };
  showPlan?: boolean;
}) {
  const api = useContext(ApiContext);
  const closeRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const [comment, setComment] = useState("");
  const [staffOnly, setStaffOnly] = useState(false);
  const [picks, setPicks] = useState<Mentionable[]>([]);
  const [waiting, setWaiting] = useState<Array<{ id: string; name: string }>>([]);
  const [newCheck, setNewCheck] = useState("");
  // B1: show a tick at once; the saved board replaces it (or undoes it if the save is refused).
  // Pending ticks belong to one saved checklist; a new board from the server drops them.
  const [pending, setPending] = useState<{ base: CheckItem[] | undefined; ticks: Record<string, boolean> }>({ base: undefined, ticks: {} });
  const ticks = pending.base === card.checklist ? pending.ticks : {};
  const setTicks = (update: (t: Record<string, boolean>) => Record<string, boolean>) =>
    setPending((p) => ({ base: card.checklist, ticks: update(p.base === card.checklist ? p.ticks : {}) }));
  const shownChecklist = card.checklist?.map((i) => (i.id in ticks ? { ...i, done: ticks[i.id] } : i));
  const [busy, setBusy] = useState(false);
  const state = cardDocState(card);
  const titleId = `lb-drawer-${card.id}`;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const canEdit = fellow !== "view";
  const canUpload = role === "student" && card.needsDoc && (state === "needed" || state === "changes_requested");
  const canReview = role === "mentor" && !fellow && state === "in_review";

  return (
    <div className="lb-scrim" onClick={onClose}>
      <aside className="lb-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <header className="lb-drawer__head">
          <div>
            <p className="lb-drawer__col">{COLUMN_TITLES[card.columnKey]}</p>
            <h2 id={titleId} className="lb-drawer__title">{card.title}</h2>
          </div>
          <button ref={closeRef} type="button" className="lb-btn" onClick={onClose}>Close</button>
        </header>

        <div className="lb-drawer__body">
          {card.status && onCardAction ? (
            <section className={`lb-status-box lb-status-box--${card.status}`} aria-label="Card status">
              <p>
                {card.status === "draft"
                  ? "Draft. Only staff can see this card. Publish it when it's ready for the student."
                  : role === "mentor"
                    ? "The student suggested this card. Accept it to add it to the board, or decline it."
                    : "You suggested this card. It waits here until your mentor accepts or declines it."}
              </p>
              <div className="lb-add__row" hidden={!canEdit}>
                {card.status === "draft" && role === "mentor" ? (
                  <>
                    <button type="button" className="lb-btn lb-btn--primary" disabled={busy} onClick={async () => { setBusy(true); await onCardAction("publish"); setBusy(false); }}>Publish to student</button>
                    <button type="button" className="lb-btn" disabled={busy} onClick={async () => { setBusy(true); if (await onCardAction("delete-draft")) onClose(); setBusy(false); }}>Delete draft</button>
                  </>
                ) : null}
                {card.status === "suggested" && role === "mentor" ? (
                  <>
                    <button type="button" className="lb-btn lb-btn--primary" disabled={busy} onClick={async () => { setBusy(true); await onCardAction("accept"); setBusy(false); }}>Accept</button>
                    <button type="button" className="lb-btn" disabled={busy} onClick={async () => { setBusy(true); if (await onCardAction("decline")) onClose(); setBusy(false); }}>Decline</button>
                  </>
                ) : null}
                {card.status === "suggested" && role === "student" ? (
                  <button type="button" className="lb-btn" disabled={busy} onClick={async () => { setBusy(true); if (await onCardAction("withdraw")) onClose(); setBusy(false); }}>Withdraw suggestion</button>
                ) : null}
              </div>
            </section>
          ) : null}
          <StatePill state={state} />
          {card.waitsOn && !card.waitsOn.done ? (
            <p className="lb-lock lb-lock--panel" role="note">
              <strong>Locked:</strong> finish “{card.waitsOn.title}” first.
              {role === "student" ? " You can still read and reply here; you can move this card once that one is in Completed." : " The student can't move this card until then; you still can."}
            </p>
          ) : null}
          {onPrerequisite && lockChoices ? (
            <div className="lb-prereq">
              <label htmlFor={`${titleId}-pre`}>Must finish first</label>
              <select
                id={`${titleId}-pre`}
                value={card.waitsOn?.id ?? ""}
                disabled={busy}
                onChange={async (e) => {
                  setBusy(true);
                  await onPrerequisite(e.target.value || null);
                  setBusy(false);
                }}
              >
                <option value="">None</option>
                {lockChoices.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>
          ) : null}
          {onTags ? (
            <section className="lb-drawer__section" aria-label="Tags">
              <h3>Tags</h3>
              <TagPicker card={card} onTags={onTags} />
            </section>
          ) : (
            <TagPills ids={card.tags} />
          )}
          {card.body ? <div className="lb-drawer__text"><CardMarkdown text={card.body} /></div> : null}

          {card.needsDoc ? (
            <section className="lb-drawer__section" aria-label="Documents">
              <h3>Documents</h3>
              {card.docs.length === 0 ? <p className="lb-muted">Nothing uploaded yet.</p> : null}
              <ol className="lb-versions" reversed>
                {[...card.docs].reverse().map((doc) => (
                  <li key={doc.id} className="lb-version">
                    {doc.locked ? null : <DocThumb doc={doc} size="drawer" />}
                    <div className="lb-version__info">
                      <p><strong>v{doc.version}</strong>{doc.locked ? " uploaded" : ` · ${doc.fileName}`}</p>
                      <p className="lb-muted">{formatTime(doc.uploadedAt)}{doc.locked ? "" : ` · ${(doc.size / 1024).toFixed(0)} KB`}</p>
                      <span className={`lb-pill lb-pill--${doc.status === "rejected" ? "changes_requested" : doc.status}`}>{DOC_STATUS_LABEL[doc.status]}</span>
                      {doc.locked ? null : <a className="lb-link" href={fileUrl(api, doc)} target="_blank" rel="noreferrer">View file</a>}
                    </div>
                  </li>
                ))}
              </ol>

              {canUpload ? (
                <form
                  className="lb-upload"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const file = fileRef.current?.files?.[0];
                    if (!file) return;
                    setBusy(true);
                    const ok = await onUpload(file);
                    setBusy(false);
                    if (ok && fileRef.current) fileRef.current.value = "";
                  }}
                >
                  <label htmlFor={`${titleId}-file`}>
                    {state === "changes_requested" ? `Upload v${card.docs.length + 1}` : "Upload your document"}
                  </label>
                  <p className="lb-muted">Under 5MB · PDF, JPG, PNG, Word · video (lab only)</p>
                  <input id={`${titleId}-file`} ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.mp4,.webm,.mov" required />
                  <button type="submit" className="lb-btn lb-btn--primary" disabled={busy}>{busy ? "Uploading…" : "Upload & submit"}</button>
                </form>
              ) : null}
              {role === "student" && state === "in_review" ? <p className="lb-muted">Waiting for your mentor to review.</p> : null}
              {fellow ? <p className="lb-muted">Only the student&rsquo;s mentor opens and reviews files.</p> : null}

              {canReview ? (
                <form
                  className="lb-review"
                  onSubmit={(e) => e.preventDefault()}
                >
                  <label htmlFor={`${titleId}-note`}>Review note (needed to request changes)</label>
                  <textarea id={`${titleId}-note`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                  <div className="lb-add__row">
                    <button
                      type="button"
                      className="lb-btn lb-btn--approve"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        if (await onReview("approve", note)) setNote("");
                        setBusy(false);
                      }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="lb-btn lb-btn--reject"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        if (await onReview("reject", note)) setNote("");
                        setBusy(false);
                      }}
                    >
                      Request changes
                    </button>
                  </div>
                </form>
              ) : null}
            </section>
          ) : null}

          {onCheck && ((role === "mentor" && canEdit) || card.checklist?.length) ? (
            <section className="lb-drawer__section" aria-label="Checklist">
              <h3>Checklist</h3>
              {card.checklist?.length ? (
                <>
                  <CheckProgress items={shownChecklist ?? card.checklist} />
                  <ul className="lb-checklist">
                    {(shownChecklist ?? card.checklist).map((item) => (
                      <li key={item.id} className={item.done ? "is-done" : undefined}>
                        <label>
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={item.done}
                            onChange={async (e) => {
                              const next = e.target.checked;
                              setTicks((t) => ({ ...t, [item.id]: next }));
                              if (!(await onCheck({ action: "check-toggle", itemId: item.id, done: next }))) {
                                setTicks((t) => {
                                  const rest = { ...t };
                                  delete rest[item.id];
                                  return rest;
                                });
                              }
                            }}
                          />
                          <span>{item.text}</span>
                        </label>
                        {role === "mentor" && canEdit ? (
                          <button
                            type="button"
                            className="lb-btn lb-btn--quiet"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              await onCheck({ action: "check-remove", itemId: item.id });
                              setBusy(false);
                            }}
                          >
                            Remove<span className="lb-sr"> {item.text}</span>
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="lb-muted">No checklist yet. Add the steps the student should tick off.</p>
              )}
              {role === "mentor" && canEdit ? (
                <form
                  className="lb-check-add"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newCheck.trim()) return;
                    setBusy(true);
                    if (await onCheck({ action: "check-add", cardId: card.id, text: newCheck })) setNewCheck("");
                    setBusy(false);
                  }}
                >
                  <label htmlFor={`${titleId}-k`} className="lb-sr">New checklist item</label>
                  <input id={`${titleId}-k`} value={newCheck} onChange={(e) => setNewCheck(e.target.value)} maxLength={255} placeholder="Add a checklist item" />
                  <button type="submit" className="lb-btn" disabled={busy}>Add</button>
                </form>
              ) : null}
            </section>
          ) : null}

          {showPlan ? (
            <PlanSection key={`${card.id}:${card.plan?.when ?? ""}:${card.plan?.where ?? ""}`} card={card} idBase={titleId} onPlan={onPlan} picks={planPicks} />
          ) : null}

          <section className="lb-drawer__section" aria-label="Thread">
            <h3>Thread</h3>
            <ol className="lb-thread">
              {card.timeline.map((t) => (
                <li key={t.id} className={`lb-thread__item lb-thread__item--${t.kind}${t.status === "rejected" ? " is-rejected" : ""}${t.status === "approved" ? " is-approved" : ""}${t.staffOnly ? " is-staff" : ""}`}>
                  <span className="lb-thread__icon" aria-hidden="true">{TIMELINE_ICON[t.kind]}</span>
                  <div>
                    <p className="lb-thread__who">
                      <strong>{t.actorName}</strong> <span className="lb-muted">{formatTime(t.at)}</span>
                      {t.staffOnly ? <span className="lb-staff-pill">Staff only</span> : null}
                    </p>
                    <div className="lb-thread__text">
                      {t.kind === "comment" ? <CardMarkdown text={t.text} mentions={t.mentions} /> : t.text}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            {waiting.length ? (
              <div className="lb-waiting" role="status">
                {waiting.map((w) => (
                  <div key={w.id} className="lb-waiting__row">
                    <p>
                      <strong>{w.name}</strong> can&rsquo;t see this board yet, so they haven&rsquo;t been told.
                      {manageAccess ? " Ask a super admin to give them view access for 30 days?" : " Ask the student's mentor to give them access."}
                      {" "}They&rsquo;ll get your message once access is approved.
                    </p>
                    {manageAccess && onAskAccess ? (
                      <div className="lb-add__row">
                        <button
                          type="button"
                          className="lb-btn lb-btn--primary"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            if (await onAskAccess(w)) setWaiting((list) => list.filter((x) => x.id !== w.id));
                            setBusy(false);
                          }}
                        >
                          Ask for access<span className="lb-sr"> for {w.name}</span>
                        </button>
                        <button type="button" className="lb-btn" onClick={() => setWaiting((list) => list.filter((x) => x.id !== w.id))}>
                          Not now<span className="lb-sr"> for {w.name}</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {canEdit ? (
            <form
              className="lb-comment"
              onSubmit={async (e) => {
                e.preventDefault();
                // Only people still named in the text are mentioned.
                const ids = picks.filter((p) => comment.includes(`@${p.name}`)).map((p) => p.id);
                const result = await onComment(comment, staffOnly || card.status === "draft", ids);
                if (result.ok) {
                  setComment("");
                  setPicks([]);
                  setWaiting(result.waiting ?? []);
                }
              }}
            >
              {card.status === "draft" ? <p className="lb-muted">Notes on a draft stay with staff.</p> : null}
              {role === "mentor" && card.status !== "draft" ? (
                <div className="lb-vis" role="group" aria-label="Who can see this reply">
                  <button type="button" aria-pressed={!staffOnly} onClick={() => setStaffOnly(false)}>Student sees</button>
                  <button type="button" aria-pressed={staffOnly} onClick={() => setStaffOnly(true)}>Staff only</button>
                </div>
              ) : null}
              <label htmlFor={`${titleId}-c`} className="lb-sr">Write a reply</label>
              {loadMentionable ? (
                <MentionComposer
                  id={`${titleId}-c`}
                  value={comment}
                  onChange={setComment}
                  picks={picks}
                  onPick={(p) => setPicks((list) => [...list, p])}
                  placeholder={staffOnly ? "Note for staff. The student won't see it." : "Write a reply…"}
                  loadPeople={loadMentionable}
                />
              ) : (
                <textarea id={`${titleId}-c`} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={staffOnly ? "Note for staff. The student won't see it." : "Write a reply…"} maxLength={4000} required />
              )}
              <QuickPicks label="Quick replies" lines={quickReplies} targetId={`${titleId}-c`} value={comment} onChange={setComment} />
              <button type="submit" className="lb-btn lb-btn--primary">{staffOnly ? "Add staff note" : "Reply"}</button>
            </form>
            ) : (
              <p className="lb-muted">You have view-only access to this board.</p>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

/* ───────────────────────── Docs tab ───────────────────────── */

function DocsFromLoopboard({ board, role, onOpen }: { board: Board; role: Role; onOpen: (id: string) => void }) {
  const api = useContext(ApiContext);
  const rows = board.cards.filter((c) => c.needsDoc);
  return (
    <section className="lb-docs" aria-labelledby="lb-docs-title">
      <h2 id="lb-docs-title" className="lb-docs__title">#docsFromLoopboard</h2>
      <p className="lb-muted">Lab mirror of the new Upload Your Docs tab. Same records as the cards.</p>
      <table className="lb-table">
        <thead>
          <tr>
            <th scope="col">Resource drop</th>
            <th scope="col">Uploaded on</th>
            <th scope="col">QC status</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((card) => {
            const doc = latestDoc(card);
            const state = cardDocState(card);
            return (
              <tr key={card.id}>
                <td>
                  {card.title}
                  <span className="lb-from">From Loopboard</span>
                </td>
                <td>{doc ? formatDate(doc.uploadedAt) : <span className="lb-dash">—</span>}</td>
                <td>{doc ? <StatePill state={state} /> : <span className="lb-dash">—</span>}</td>
                <td>
                  {doc && !doc.locked ? (
                    <a className="lb-btn" href={fileUrl(api, doc)} target="_blank" rel="noreferrer">view</a>
                  ) : null}{" "}
                  <button type="button" className="lb-btn lb-btn--primary" onClick={() => onOpen(card.id)}>
                    {role === "student" && (state === "needed" || state === "changes_requested") ? "upload" : "open card"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/* ───────────────────────── Access (R2b) ───────────────────────── */

const shortDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
const LEVEL_WORD: Record<AccessPerson["level"], string> = { view: "view", edit: "edit" };

/** D4: the student and fellows see who else is helping, with level and end date only. */
function AlsoHelping({ people }: { people: AccessPerson[] }) {
  const live = people.filter((p) => p.status === "active");
  if (!live.length) return null;
  return (
    <p className="lb-helping">
      <strong>Also helping:</strong>{" "}
      {live.map((p, i) => (
        <span key={p.grantId}>
          {i ? " · " : ""}
          {p.person} ({LEVEL_WORD[p.level]}) until {shortDay(p.expiresAt)}
        </span>
      ))}
    </p>
  );
}

/** R2: the board's manager sees who has access, asks for a colleague's help, and removes access. */
function AccessPanel({ people, onAction, reasons }: { people: AccessPerson[]; onAction: (payload: Record<string, unknown>) => Promise<boolean>; reasons?: string[] }) {
  const api = useContext(ApiContext);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [candidates, setCandidates] = useState<Array<{ id: string; name: string }> | null>(null);
  const [granteeId, setGranteeId] = useState("");
  const [level, setLevel] = useState<"view" | "edit">("view");
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();

  const loadCandidates = useCallback(async () => {
    try {
      const data = (await (await fetch(`${api}?candidates=1`, { cache: "no-store" })).json()) as { ok: boolean; people?: Array<{ id: string; name: string }> };
      setCandidates(data.people ?? []);
    } catch {
      setCandidates([]);
    }
  }, [api]);

  const active = people.filter((p) => p.status === "active");
  const waiting = people.filter((p) => p.status === "requested");

  return (
    <details
      className="lb-access"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>
        People helping on this board <span className="lb-col__count">{active.length}</span>
        {waiting.length ? <span className="lb-access__waiting"> · {waiting.length} waiting for approval</span> : null}
      </summary>
      <div className="lb-access__body">
        {people.length ? (
          <ul className="lb-access__list">
            {[...active, ...waiting].map((p) => (
              <li key={p.grantId}>
                <p>
                  <strong>{p.person}</strong> · {p.level === "edit" ? "Edit" : "View only"} ·{" "}
                  {p.status === "active" ? `until ${shortDay(p.expiresAt)}` : "waiting for a super admin"}
                </p>
                {p.reason ? <p className="lb-muted">Asked by {p.requestedBy ?? "staff"}: {p.reason}</p> : null}
                <button
                  type="button"
                  className="lb-btn lb-btn--quiet"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    await onAction({ action: "access-revoke", grantId: p.grantId });
                    setBusy(false);
                  }}
                >
                  {p.status === "active" ? "Remove access" : "Cancel request"}
                  <span className="lb-sr"> for {p.person}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="lb-muted">Only you and the student can see this board.</p>
        )}

        {asking ? (
          <form
            className="lb-add lb-access__form"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const ok = await onAction({ action: "access-request", granteeId, level, days: Number(days), reason });
              setBusy(false);
              if (ok) {
                setAsking(false);
                setGranteeId("");
                setLevel("view");
                setDays("30");
                setReason("");
                setCandidates(null);
              }
            }}
          >
            <label htmlFor={`${id}-p`}>Colleague</label>
            <select id={`${id}-p`} value={granteeId} onChange={(e) => setGranteeId(e.target.value)} required>
              <option value="">{candidates === null ? "Loading…" : candidates.length ? "Choose…" : "Nobody else to ask"}</option>
              {(candidates ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <fieldset className="lb-access__level">
              <legend>Access</legend>
              <label className="lb-check"><input type="radio" name={`${id}-l`} checked={level === "view"} onChange={() => setLevel("view")} /> View only</label>
              <label className="lb-check"><input type="radio" name={`${id}-l`} checked={level === "edit"} onChange={() => setLevel("edit")} /> Edit cards</label>
            </fieldset>
            <label htmlFor={`${id}-d`}>For how many days (1 to 90)</label>
            <input id={`${id}-d`} type="number" inputMode="numeric" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} required />
            <label htmlFor={`${id}-r`}>Why (the super admin sees this)</label>
            <textarea id={`${id}-r`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required />
            <QuickPicks label="Common reasons" lines={reasons} targetId={`${id}-r`} value={reason} onChange={setReason} joiner="; " />
            <p className="lb-muted">They will see this board only: not the student&rsquo;s documents, notes or profile.</p>
            <div className="lb-add__row">
              <button type="submit" className="lb-btn lb-btn--primary" disabled={busy}>{busy ? "Sending…" : "Send request"}</button>
              <button type="button" className="lb-btn" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="lb-btn lb-btn--ghost"
            onClick={() => {
              setAsking(true);
              if (candidates === null) void loadCandidates();
            }}
          >
            + Ask a colleague to help
          </button>
        )}
      </div>
    </details>
  );
}

/* ───────────────────────── Lab ───────────────────────── */

export function LoopboardLab({
  initialRole,
  initialTab,
  mode = "lab",
  api = LAB_API,
  heading,
  templates,
  fellow,
  manageAccess = false
}: {
  initialRole: Role;
  initialTab: "board" | "docs";
  /** "live" = real database: role is fixed by the login, no reset. */
  mode?: "lab" | "live";
  api?: string;
  /** Big title (e.g. the student's name in Workspace). Defaults to "Loopboard". */
  heading?: string;
  /** B2, staff live board only: templates the mentor may apply (every card arrives as a draft). */
  templates?: TemplateOption[];
  /** R2b: the signed-in staff member works here through a fellow grant (level and end date). */
  fellow?: { level: "view" | "edit"; until: string | null };
  /** R2b: the signed-in staff member manages this board (assigned mentor or manage_all) and may ask for help. */
  manageAccess?: boolean;
}) {
  const live = mode === "live";
  const [board, setBoardState] = useState<Board | null>(null);
  const [role, setRole] = useState<Role>(initialRole);
  const [tab, setTab] = useState<"board" | "docs">(initialTab);
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [arrived, setArrived] = useState<Set<string>>(new Set());
  const boardRef = useRef<Board | null>(null);
  const actor = ACTORS[role];

  const setBoard = useCallback((next: Board) => {
    boardRef.current = next;
    setBoardState(next);
  }, []);

  useEffect(() => {
    fetch(api, { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { ok: boolean; board?: Board; message?: string }) => {
        if (data.board) setBoard(data.board);
        else setToast(data.message ?? "Lab is not available here.");
      })
      .catch(() => setToast("Could not load the lab."));
  }, [api, setBoard]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!live) url.searchParams.set("face", role);
    url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url);
  }, [live, role, tab]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  /** Highlight cards the workflow moved by itself (upload → Draft Phase, approve → Completed). */
  const markAutoMoves = useCallback((before: Board | null, after: Board) => {
    if (!before) return;
    const moved = after.cards.filter((c) => before.cards.find((b) => b.id === c.id)?.columnKey !== c.columnKey).map((c) => c.id);
    if (!moved.length) return;
    setArrived(new Set(moved));
    window.setTimeout(() => setArrived(new Set()), 1800);
  }, []);

  /**
   * LB-5 smart refresh (live only): while the tab is visible, ask the server every few seconds
   * whether the board changed (one small fingerprint) and reload only then. Paused mid-drag.
   */
  const draggingRef = useRef(false);
  useEffect(() => {
    draggingRef.current = activeId !== null;
  }, [activeId]);
  useEffect(() => {
    if (!live) return;
    let last: string | null = null;
    let stopped = false;
    let inFlight = false;
    const tick = async () => {
      if (stopped || inFlight || draggingRef.current || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const res = await fetch(`${api}${api.includes("?") ? "&" : "?"}version=1`, { cache: "no-store" });
        const data = (await res.json()) as { ok: boolean; version?: string };
        if (!data.ok || !data.version) return;
        if (last !== null && data.version !== last && !draggingRef.current) {
          const before = boardRef.current;
          const next = (await (await fetch(api, { cache: "no-store" })).json()) as { ok: boolean; board?: Board };
          if (next.board && !stopped && !draggingRef.current) {
            markAutoMoves(before, next.board);
            setBoard(next.board);
          }
        }
        last = data.version;
      } catch {
        // offline or signed out: try again on the next tick
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [api, live, markAutoMoves, setBoard]);


  const postData = useCallback(
    async (payload: Record<string, unknown> | FormData, opts: { autoMoves?: boolean } = {}) => {
      const before = boardRef.current;
      const res = await fetch(api, {
        method: "POST",
        ...(payload instanceof FormData ? { body: payload } : { body: JSON.stringify(payload), headers: { "content-type": "application/json" } })
      });
      const data = (await res.json()) as { ok: boolean; board?: Board; message?: string; note?: string | null; waiting?: Array<{ id: string; name: string }> };
      if (data.board) {
        if (opts.autoMoves) markAutoMoves(before, data.board);
        setBoard(data.board);
      }
      if (!data.ok) setToast(data.message ?? "Not allowed.");
      else if (data.note === "moved") setToast("Card moved by the workflow.");
      else if (data.note) setToast(data.note);
      return data;
    },
    [api, markAutoMoves, setBoard]
  );
  const post = useCallback(
    async (payload: Record<string, unknown> | FormData, opts: { autoMoves?: boolean } = {}): Promise<boolean> => (await postData(payload, opts)).ok,
    [postData]
  );
  const mentionCache = useRef<Mentionable[] | null>(null);
  const loadMentionable = useCallback(async (): Promise<Mentionable[]> => {
    if (mentionCache.current) return mentionCache.current;
    try {
      const data = (await (await fetch(`${api}${api.includes("?") ? "&" : "?"}mentionable=1`, { cache: "no-store" })).json()) as { ok: boolean; people?: Mentionable[] };
      mentionCache.current = data.people ?? [];
    } catch {
      return [];
    }
    return mentionCache.current;
  }, [api]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const columnOf = useCallback(
    (id: string): ColumnKey | null => {
      if (!board) return null;
      if (id.startsWith("col:")) return id.slice(4) as ColumnKey;
      return board.cards.find((c) => c.id === id)?.columnKey ?? null;
    },
    [board]
  );

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (!board || !e.over) return;
    const cardId = String(e.active.id);
    const overId = String(e.over.id);
    const to = columnOf(overId);
    const card = board.cards.find((c) => c.id === cardId);
    if (!to || !card) return;
    const list = cardsIn(board, to);
    const index = overId.startsWith("col:") ? list.filter((c) => c.id !== cardId).length : Math.max(0, list.findIndex((c) => c.id === overId));
    if (card.columnKey === to && list.findIndex((c) => c.id === cardId) === index) return;
    const local = moveCard(board, actor, cardId, to, index);
    if (!local.ok) {
      setToast(local.reason);
      return;
    }
    setBoard(local.board);
    void post({ action: "move", as: role, cardId, to, index });
  };

  const activeCard = board && activeId ? board.cards.find((c) => c.id === activeId) ?? null : null;
  const openCard = board && openId ? board.cards.find((c) => c.id === openId) ?? null : null;
  const dropAnimation = useMemo(() => (prefersReducedMotion() ? null : undefined), []);

  if (!board) {
    return (
      <main className="lb-lab">
        <p className="lb-muted" role="status">{toast || "Loading Loopboard lab…"}</p>
      </main>
    );
  }

  return (
    <ApiContext.Provider value={api}>
    <TagsContext.Provider value={board.tags ?? NO_TAGS}>
    <main className="lb-lab" data-face={role}>
      <header className="lb-top">
        <div>
          <p className="lb-top__eyebrow">
            {heading
              ? "Loopboard"
              : live
                ? `Live · real database · signed in as ${role === "student" ? "the student" : "the mentor"}`
                : "Preview lab · no database · resets when the dev server restarts"}
          </p>
          <h1 className="lb-top__title">{heading ?? "Loopboard"}</h1>
        </div>
        {live ? null : (
        <div className="lb-top__controls">
          <div className="lb-seg" role="group" aria-label="View as">
            {(["student", "mentor"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={role === r} className={role === r ? "is-on" : ""} onClick={() => setRole(r)}>
                {r === "student" ? "Student" : "Mentor"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="lb-btn"
            onClick={async () => {
              setOpenId(null);
              await post({ action: "reset" });
              setToast("Lab reset.");
            }}
          >
            Reset lab
          </button>
        </div>
        )}
      </header>

      {live && fellow ? (
        <p className="lb-helping lb-helping--you">
          <strong>{fellow.level === "edit" ? "You can edit cards on this board" : "View only"}</strong> · your access ends {shortDay(fellow.until)}.
          {fellow.level === "edit" ? " Column rules and document reviews stay with the student's mentor." : ""}
        </p>
      ) : null}
      {live && board.people && role === "student" ? <AlsoHelping people={board.people} /> : null}
      {live && board.people && manageAccess && !fellow ? <AccessPanel people={board.people} onAction={(payload) => post(payload)} reasons={board.quickReplies?.helper} /> : null}

      <nav className="lb-tabs" aria-label="Lab tabs">
        <button type="button" aria-pressed={tab === "board"} className={tab === "board" ? "is-on" : ""} onClick={() => setTab("board")}>#loopboard</button>
        <button type="button" aria-pressed={tab === "docs"} className={tab === "docs" ? "is-on" : ""} onClick={() => setTab("docs")}>#docsFromLoopboard</button>
      </nav>

      {tab === "board" ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <div className="lb-stage">
            <div className="lb-columns">
              {board.columns.map((column) => (
                <BoardColumn
                  key={column.key}
                  column={column}
                  cards={cardsIn(board, column.key)}
                  role={role}
                  blocked={Boolean(activeId && !canMove(board, actor, activeId, column.key).ok)}
                  arrived={arrived}
                  onOpen={setOpenId}
                  onRule={(key, value) => void post({ action: "rule", as: role, column: key, studentCanDrop: value })}
                  onAdd={(input) => post({ action: "add", as: role, ...input })}
                  onSuggest={live ? (input) => post({ action: "suggest", ...input }) : undefined}
                  templates={templates}
                  onApplyTemplate={live && templates ? (templateId) => post({ action: "apply-template", templateId }) : undefined}
                  fellow={fellow?.level}
                />
              ))}
            </div>
          </div>
          <DragOverlay dropAnimation={dropAnimation}>
            {activeCard ? <div className="lb-overlay"><CardFace card={activeCard} /></div> : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <DocsFromLoopboard board={board} role={role} onOpen={setOpenId} />
      )}

      {openCard ? (
        <CardDrawer
          key={openCard.id}
          card={openCard}
          role={role}
          fellow={fellow?.level}
          onClose={() => setOpenId(null)}
          onUpload={async (file) => {
            if (!live) {
              const form = new FormData();
              form.set("as", role);
              form.set("cardId", openCard.id);
              form.set("file", file);
              return post(form, { autoMoves: true });
            }
            // Live: straight to Storage (same Phase 4D path as Upload Your Docs), never through our route.
            const storageClient = createStudentDocumentStorageClient();
            if (!storageClient || !openCard.slotId) {
              setToast("Uploads are unavailable right now.");
              return false;
            }
            const result = await uploadStudentDocument({ requirementId: openCard.slotId, file, storageClient, onStatus: setToast });
            if (!result.ok) {
              setToast(result.message);
              return false;
            }
            return post({ action: "uploaded", cardId: openCard.id, documentId: result.documentId }, { autoMoves: true });
          }}
          onReview={(decision, note) => post({ action: "review", as: role, cardId: openCard.id, decision, note }, { autoMoves: true })}
          onComment={async (body, staffOnly, mentionIds) => {
            const data = await postData({ action: "comment", as: role, cardId: openCard.id, body, ...(staffOnly ? { visibility: "staff_only" } : {}), ...(mentionIds.length ? { mentionIds } : {}) });
            return { ok: data.ok, waiting: data.waiting };
          }}
          loadMentionable={live ? loadMentionable : undefined}
          manageAccess={manageAccess && !fellow}
          onAskAccess={async (person) => {
            mentionCache.current = null;
            return post({ action: "access-request", granteeId: person.id, level: "view", days: 30, reason: `Mentioned on the card "${openCard.title}"` });
          }}
          onCheck={live ? (payload) => post({ ...payload, as: role }) : undefined}
          onCardAction={live ? (action) => post({ action, cardId: openCard.id }) : undefined}
          quickReplies={role === "student" ? board.quickReplies?.student : board.quickReplies?.staff}
          lockChoices={board.cards.filter((c) => c.id !== openCard.id && !c.status).map((c) => ({ id: c.id, title: c.title }))}
          onPrerequisite={
            live && role === "mentor" && fellow?.level !== "view"
              ? (prerequisiteId) => post({ action: "prerequisite", cardId: openCard.id, prerequisiteId })
              : undefined
          }
          showPlan={live && openCard.status !== "draft"}
          onPlan={live && role === "student" ? (when, where) => post({ action: "plan", cardId: openCard.id, when, where }) : undefined}
          planPicks={board.quickReplies ? { when: board.quickReplies.planWhen, where: board.quickReplies.planWhere } : undefined}
          onTags={
            live && (role === "mentor" ? fellow?.level !== "view" : openCard.byStudent)
              ? (tagIds) => post({ action: "tags", cardId: openCard.id, tagIds })
              : undefined
          }
        />
      ) : null}

      <div className="lb-toast" role="status" aria-live="polite">{toast}</div>
    </main>
    </TagsContext.Provider>
    </ApiContext.Provider>
  );
}
