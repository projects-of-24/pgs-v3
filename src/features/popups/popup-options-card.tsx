"use client";

import { useId, useState, type FormEvent } from "react";
import { cleanOptionLabel, OPTION_MAX_LENGTH, optionLabelError, type OptionListKey, type PopupOption } from "./popup-registry";

type Result = { ok?: boolean; message?: string; options?: PopupOption[] };
/** Long lists (countries) get a search box and scroll inside the card. */
const SEARCH_FROM = 12;

type Row = { id: string; mode: "edit" | "delete"; label: string; error: string };

async function send(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<Result> {
  try {
    const response = await fetch(url, {
      method,
      ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {})
    });
    const data = (await response.json().catch(() => ({}))) as Result;
    return { ...data, ok: response.ok && data.ok !== false };
  } catch {
    return { ok: false, message: "Network problem. Check your connection and try again." };
  }
}

/** One popup on /ops/popups: add, edit and delete its dropdown options. */
export function PopupOptionsCard({ popupKey, popup, initial, embedded = false, onSaved }: {
  popupKey: OptionListKey;
  popup: { title: string; description: string; question: string };
  initial: PopupOption[];
  /** Inside a popup's words card: no card frame, the list name as a small heading. */
  embedded?: boolean;
  onSaved?: () => void;
}) {
  const uid = useId();
  const [options, setOptions] = useState(initial);
  const [label, setLabel] = useState("");
  const [search, setSearch] = useState("");
  const [addError, setAddError] = useState("");
  const [row, setRow] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const term = search.trim().toLowerCase();
  const shown = term ? options.filter((option) => option.label.toLowerCase().includes(term)) : options;
  const base = `/api/admin/popups/${popupKey}`;

  async function run(url: string, method: "POST" | "PATCH" | "DELETE", body: unknown, success: string): Promise<string> {
    setBusy(true);
    setDone("");
    const result = await send(url, method, body);
    setBusy(false);
    if (!result.ok) return result.message ?? "Unable to save. Please try again.";
    if (result.options) setOptions(result.options);
    setDone(success);
    onSaved?.();
    return "";
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const clean = cleanOptionLabel(label);
    const error = optionLabelError(clean) || (await run(base, "POST", { label: clean }, `Added “${clean}”.`));
    setAddError(error);
    if (!error) setLabel("");
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!row) return;
    const clean = cleanOptionLabel(row.label);
    const error = optionLabelError(clean) || (await run(`${base}/${row.id}`, "PATCH", { label: clean }, `Saved “${clean}”.`));
    setRow(error ? { ...row, error } : null);
  }

  async function remove(option: PopupOption) {
    const error = await run(`${base}/${option.id}`, "DELETE", undefined, `Deleted “${option.label}”.`);
    setRow(error ? { id: option.id, mode: "delete", label: option.label, error } : null);
  }

  return (
    <div role="region" className={embedded ? "ops-popup-card ops-popup-card--embedded" : "ops-lms-card ops-popup-card"} aria-labelledby={`${uid}-title`}>
      {embedded ? (
        <h3 id={`${uid}-title`}>Dropdown options</h3>
      ) : (
        <>
          <h2 id={`${uid}-title`}>{popup.title}</h2>
          <p>{popup.description}</p>
          <p className="ops-popup-question">{popup.question}</p>
        </>
      )}

      {options.length > SEARCH_FROM ? (
        <label className="ops-lms-field ops-popup-search">
          <span>Search {options.length} options</span>
          <input type="search" className="ops-lms-input" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      ) : null}

      {shown.length ? null : <p className="ops-popup-none">No option matches “{search.trim()}”.</p>}
      <ul className="ops-popup-options">
        {shown.map((option) => {
          const current = row?.id === option.id ? row : null;
          if (current?.mode === "edit") {
            return (
              <li key={option.id}>
                <form className="ops-lms-inline-edit" onSubmit={saveEdit} noValidate>
                  <label className="ops-lms-field">
                    <span className="ops:sr-only">Edit {option.label}</span>
                    <input
                      className="ops-lms-input"
                      value={current.label}
                      maxLength={OPTION_MAX_LENGTH}
                      autoFocus
                      aria-invalid={current.error ? true : undefined}
                      aria-describedby={current.error ? `${uid}-row` : undefined}
                      onChange={(event) => setRow({ ...current, label: event.target.value, error: "" })}
                      onKeyDown={(event) => { if (event.key === "Escape") setRow(null); }}
                    />
                  </label>
                  <button type="submit" className="ops-lms-btn" disabled={busy}>Save</button>
                  <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy} onClick={() => setRow(null)}>Cancel</button>
                  {current.error ? <p className="ops-lms-error" role="alert" id={`${uid}-row`}>{current.error}</p> : null}
                </form>
              </li>
            );
          }
          return (
            <li key={option.id}>
              <span className="ops-popup-label">{current ? `Delete “${option.label}”?` : option.label}</span>
              <div className="ops-lms-actions">
                {current ? (
                  <>
                    <button type="button" className="ops-lms-icon-btn ops-popup-danger" autoFocus disabled={busy} onClick={() => void remove(option)}>Delete</button>
                    <button type="button" className="ops-lms-icon-btn" disabled={busy} onClick={() => setRow(null)}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="ops-lms-icon-btn" aria-label={`Edit ${option.label}`} disabled={busy}
                      onClick={() => { setDone(""); setRow({ id: option.id, mode: "edit", label: option.label, error: "" }); }}>Edit</button>
                    <button type="button" className="ops-lms-icon-btn ops-popup-danger" aria-label={`Delete ${option.label}`}
                      disabled={busy || options.length === 1}
                      title={options.length === 1 ? "Keep at least one option in the popup." : undefined}
                      onClick={() => { setDone(""); setRow({ id: option.id, mode: "delete", label: option.label, error: "" }); }}>Delete</button>
                  </>
                )}
              </div>
              {current?.error ? <p className="ops-lms-error" role="alert">{current.error}</p> : null}
            </li>
          );
        })}
      </ul>

      <form className="ops-lms-add" onSubmit={add} noValidate>
        <label className="ops-lms-field">
          <span>New option</span>
          <input
            className="ops-lms-input"
            value={label}
            maxLength={OPTION_MAX_LENGTH}
            aria-invalid={addError ? true : undefined}
            aria-describedby={addError ? `${uid}-add` : undefined}
            onChange={(event) => { setLabel(event.target.value); if (addError) setAddError(""); }}
          />
        </label>
        <button type="submit" className="ops-lms-btn" disabled={busy}>Add option</button>
        {addError ? <p className="ops-lms-error" role="alert" id={`${uid}-add`}>{addError}</p> : null}
      </form>
      <p className="ops-lms-status ops-lms-status--ok" role="status">{done}</p>
    </div>
  );
}
