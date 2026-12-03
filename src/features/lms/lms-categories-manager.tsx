"use client";

import { useId, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { LmsCategory, LmsLevel } from "@/features/lms/lms-setup-data";

type Tab = "categories" | "levels";
type Status = { kind: "ok" | "error"; text: string } | null;
type ApiResult = { ok?: boolean; message?: string; errors?: Record<string, string>; categories?: LmsCategory[]; levels?: LmsLevel[] };

async function send(url: string, method: "POST" | "PUT" | "PATCH", body: unknown): Promise<{ ok: boolean; data: ApiResult }> {
  try {
    const response = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = (await response.json().catch(() => ({}))) as ApiResult;
    return { ok: response.ok && data.ok !== false, data };
  } catch {
    return { ok: false, data: { message: "Network problem. Check your connection and try again." } };
  }
}

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p role="status" className={`ops-lms-status ops-lms-status--${status.kind}`}>
      {status.text}
    </p>
  );
}

export function LmsCategoriesManager({
  initialCategories,
  initialLevels,
  initialTab
}: {
  initialCategories: LmsCategory[];
  initialLevels: LmsLevel[];
  initialTab: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const tabsId = useId();

  function choose(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "levels") url.searchParams.set("tab", "levels");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }

  return (
    <div className="ops-lms">
      <div className="ops-lms-tabs" role="tablist" aria-label="Categories and levels">
        {(
          [
            ["categories", "Categories"],
            ["levels", "Levels"]
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${tabsId}-${key}`}
            aria-selected={tab === key}
            aria-controls={`${tabsId}-${key}-panel`}
            className="ops-lms-tab"
            onClick={() => choose(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${tabsId}-${tab}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
        {tab === "categories" ? (
          <CategoriesPanel initial={initialCategories} />
        ) : (
          <LevelsPanel initial={initialLevels} />
        )}
      </div>
    </div>
  );
}

function CategoriesPanel({ initial }: { initial: LmsCategory[] }) {
  const [rows, setRows] = useState(initial);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; error: string } | null>(null);

  async function run(url: string, method: "POST" | "PUT", body: unknown, done: string) {
    setBusy(true);
    setStatus(null);
    const result = await send(url, method, body);
    setBusy(false);
    if (result.data.categories) setRows(result.data.categories);
    if (!result.ok) {
      setStatus({ kind: "error", text: result.data.message ?? "Unable to save." });
      return result;
    }
    setStatus({ kind: "ok", text: done });
    return result;
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return setNameError("Give the category a name.");
    if (clean.length > 60) return setNameError("Keep the category name to 60 characters.");
    setNameError("");
    const result = await run("/api/lms/admin/categories", "POST", { name: clean }, `Added "${clean}".`);
    if (result.ok) {
      setName("");
    } else {
      // Shown under the field, so not repeated in the status line.
      setNameError(result.data.errors?.name ?? result.data.message ?? "Unable to add.");
      setStatus(null);
    }
  }

  async function saveRename(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const clean = editing.name.trim().replace(/\s+/g, " ");
    if (!clean) return setEditing({ ...editing, error: "Give the category a name." });
    if (clean.length > 60) return setEditing({ ...editing, error: "Keep the category name to 60 characters." });
    const result = await run(`/api/lms/admin/categories/${editing.id}/name`, "PUT", { name: clean }, `Renamed to "${clean}".`);
    if (result.ok) {
      setEditing(null);
    } else {
      setEditing({ ...editing, error: result.data.errors?.name ?? result.data.message ?? "Unable to rename." });
      setStatus(null);
    }
  }

  return (
    <div role="region" className="ops-lms-card" aria-labelledby="lms-categories-heading">
      <h2 id="lms-categories-heading">Categories</h2>
      <p>Creators pick one when they build a course. The order here is the order students see. Hidden categories stay on existing courses but can&apos;t be picked.</p>

      <form className="ops-lms-add" onSubmit={add} noValidate>
        <label className="ops-lms-field" style={{ flex: "1 1 260px" }}>
          <span>New category</span>
          <input
            className="ops-lms-input"
            value={name}
            maxLength={80}
            onChange={(event) => {
              setName(event.target.value);
              if (nameError) setNameError("");
            }}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "lms-category-name-error" : undefined}
            placeholder="For example: Study abroad basics"
          />
          {nameError ? (
            <p id="lms-category-name-error" className="ops-lms-error">
              {nameError}
            </p>
          ) : null}
        </label>
        <button type="submit" className="ops-lms-btn" disabled={busy} style={{ marginTop: 26 }}>
          Add category
        </button>
      </form>

      <div className="ops-lms-table-wrap" style={{ marginTop: 18 }}>
        <table className="ops-lms-table">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Name</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="ops:sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="ops-lms-empty">
                  No categories yet. Add the first one above.
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr key={row.id} className={row.is_hidden ? "is-hidden" : undefined}>
                  <td className="ops-lms-order">{index + 1}</td>
                  <td>
                    {editing?.id === row.id ? (
                      <form className="ops-lms-inline-edit" onSubmit={saveRename} noValidate>
                        <label className="ops-lms-field">
                          <span className="ops:sr-only">Category name</span>
                          <input
                            className="ops-lms-input"
                            value={editing.name}
                            maxLength={80}
                            autoFocus
                            aria-invalid={editing.error ? true : undefined}
                            aria-describedby={editing.error ? `lms-rename-${row.id}` : undefined}
                            onChange={(event) => setEditing({ ...editing, name: event.target.value, error: "" })}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setEditing(null);
                            }}
                          />
                        </label>
                        <button type="submit" className="ops-lms-btn" disabled={busy}>
                          Save
                        </button>
                        <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                        {editing.error ? (
                          <p id={`lms-rename-${row.id}`} className="ops-lms-error" style={{ flexBasis: "100%" }}>
                            {editing.error}
                          </p>
                        ) : null}
                      </form>
                    ) : (
                      row.name
                    )}
                  </td>
                  <td>
                    <span className={`ops-lms-chip ${row.is_hidden ? "ops-lms-chip--muted" : "ops-lms-chip--ok"}`}>
                      {row.is_hidden ? "Hidden" : "Shown"}
                    </span>
                  </td>
                  <td>
                    <div className="ops-lms-actions">
                      <button
                        type="button"
                        className="ops-lms-icon-btn"
                        aria-label={`Move ${row.name} up`}
                        disabled={busy || index === 0}
                        onClick={() => void run(`/api/lms/admin/categories/${row.id}/move`, "PUT", { direction: "up" }, `Moved "${row.name}" up.`)}
                      >
                        <ArrowUp aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="ops-lms-icon-btn"
                        aria-label={`Move ${row.name} down`}
                        disabled={busy || index === rows.length - 1}
                        onClick={() => void run(`/api/lms/admin/categories/${row.id}/move`, "PUT", { direction: "down" }, `Moved "${row.name}" down.`)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="ops-lms-icon-btn"
                        disabled={busy}
                        onClick={() => setEditing({ id: row.id, name: row.name, error: "" })}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="ops-lms-icon-btn"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            `/api/lms/admin/categories/${row.id}/hidden`,
                            "PUT",
                            { hidden: !row.is_hidden },
                            row.is_hidden ? `"${row.name}" is shown again.` : `"${row.name}" is hidden.`
                          )
                        }
                      >
                        {row.is_hidden ? "Show" : "Hide"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <StatusLine status={status} />
      </div>
    </div>
  );
}

function LevelsPanel({ initial }: { initial: LmsLevel[] }) {
  const [rows, setRows] = useState(initial);
  const [draft, setDraft] = useState({ name: "", description: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; description: string; error: string } | null>(null);

  function check(name: string, description: string): Record<string, string> {
    const found: Record<string, string> = {};
    const clean = name.trim();
    if (!clean) found.name = "Give the level a name.";
    else if (clean.length > 60) found.name = "Keep the level name to 60 characters.";
    if (description.trim().length > 300) found.description = "Keep the description to 300 characters.";
    return found;
  }

  async function run(url: string, method: "POST" | "PUT" | "PATCH", body: unknown, done: string) {
    setBusy(true);
    setStatus(null);
    const result = await send(url, method, body);
    setBusy(false);
    if (result.data.levels) setRows(result.data.levels);
    setStatus(result.ok ? { kind: "ok", text: done } : { kind: "error", text: result.data.message ?? "Unable to save." });
    return result;
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const found = check(draft.name, draft.description);
    setErrors(found);
    if (Object.keys(found).length) return;
    const name = draft.name.trim().replace(/\s+/g, " ");
    const result = await run("/api/lms/admin/levels", "POST", { name, description: draft.description }, `Added "${name}".`);
    if (result.ok) {
      setDraft({ name: "", description: "" });
    } else {
      setErrors(result.data.errors ?? { name: result.data.message ?? "Unable to add." });
      setStatus(null);
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const found = check(editing.name, editing.description);
    if (Object.keys(found).length) return setEditing({ ...editing, error: Object.values(found)[0] });
    const name = editing.name.trim().replace(/\s+/g, " ");
    const result = await run(`/api/lms/admin/levels/${editing.id}`, "PATCH", { name, description: editing.description }, `Saved "${name}".`);
    if (result.ok) {
      setEditing(null);
    } else {
      setEditing({ ...editing, error: Object.values(result.data.errors ?? {})[0] ?? result.data.message ?? "Unable to save." });
      setStatus(null);
    }
  }

  return (
    <div role="region" className="ops-lms-card" aria-labelledby="lms-levels-heading">
      <h2 id="lms-levels-heading">Levels</h2>
      <p>How hard a course is. Creators pick one per course; students can filter by it.</p>

      <form className="ops-lms-add" onSubmit={add} noValidate>
        <label className="ops-lms-field" style={{ flex: "1 1 200px" }}>
          <span>New level</span>
          <input
            className="ops-lms-input"
            value={draft.name}
            maxLength={80}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "lms-level-name-error" : undefined}
            onChange={(event) => {
              setDraft({ ...draft, name: event.target.value });
              if (errors.name) setErrors({ ...errors, name: "" });
            }}
          />
          {errors.name ? (
            <p id="lms-level-name-error" className="ops-lms-error">
              {errors.name}
            </p>
          ) : null}
        </label>
        <label className="ops-lms-field" style={{ flex: "2 1 280px" }}>
          <span>Description (optional)</span>
          <input
            className="ops-lms-input"
            value={draft.description}
            maxLength={320}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={errors.description ? "lms-level-description-error" : undefined}
            onChange={(event) => {
              setDraft({ ...draft, description: event.target.value });
              if (errors.description) setErrors({ ...errors, description: "" });
            }}
          />
          {errors.description ? (
            <p id="lms-level-description-error" className="ops-lms-error">
              {errors.description}
            </p>
          ) : null}
        </label>
        <button type="submit" className="ops-lms-btn" disabled={busy} style={{ marginTop: 26 }}>
          Add level
        </button>
      </form>

      <div className="ops-lms-table-wrap" style={{ marginTop: 18 }}>
        <table className="ops-lms-table">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Name</th>
              <th scope="col">Description</th>
              <th scope="col">
                <span className="ops:sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="ops-lms-empty">
                  No levels yet.
                </td>
              </tr>
            ) : (
              rows.map((row, index) =>
                editing?.id === row.id ? (
                  <tr key={row.id}>
                    <td className="ops-lms-order">{index + 1}</td>
                    <td colSpan={3}>
                      <form className="ops-lms-inline-edit" onSubmit={saveEdit} noValidate>
                        <label className="ops-lms-field">
                          <span className="ops:sr-only">Level name</span>
                          <input
                            className="ops-lms-input"
                            value={editing.name}
                            maxLength={80}
                            autoFocus
                            onChange={(event) => setEditing({ ...editing, name: event.target.value, error: "" })}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setEditing(null);
                            }}
                          />
                        </label>
                        <label className="ops-lms-field" style={{ flex: 1, minWidth: 200 }}>
                          <span className="ops:sr-only">Description</span>
                          <input
                            className="ops-lms-input"
                            value={editing.description}
                            maxLength={320}
                            placeholder="Description (optional)"
                            onChange={(event) => setEditing({ ...editing, description: event.target.value, error: "" })}
                          />
                        </label>
                        <button type="submit" className="ops-lms-btn" disabled={busy}>
                          Save
                        </button>
                        <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                        {editing.error ? (
                          <p className="ops-lms-error" role="alert" style={{ flexBasis: "100%" }}>
                            {editing.error}
                          </p>
                        ) : null}
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={row.id}>
                    <td className="ops-lms-order">{index + 1}</td>
                    <td>{row.name}</td>
                    <td>{row.description ?? <span className="ops-lms-chip ops-lms-chip--muted">None</span>}</td>
                    <td>
                      <div className="ops-lms-actions">
                        <button
                          type="button"
                          className="ops-lms-icon-btn"
                          aria-label={`Move ${row.name} up`}
                          disabled={busy || index === 0}
                          onClick={() => void run(`/api/lms/admin/levels/${row.id}/move`, "PUT", { direction: "up" }, `Moved "${row.name}" up.`)}
                        >
                          <ArrowUp aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="ops-lms-icon-btn"
                          aria-label={`Move ${row.name} down`}
                          disabled={busy || index === rows.length - 1}
                          onClick={() => void run(`/api/lms/admin/levels/${row.id}/move`, "PUT", { direction: "down" }, `Moved "${row.name}" down.`)}
                        >
                          <ArrowDown aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="ops-lms-icon-btn"
                          disabled={busy}
                          onClick={() => setEditing({ id: row.id, name: row.name, description: row.description ?? "", error: "" })}
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              )
            )}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <StatusLine status={status} />
      </div>
    </div>
  );
}
