"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import {
  APPROVAL_MODE_LABELS,
  parseTemplateInput,
  REVIEW_FREQUENCY_LABELS,
  TEMPLATE_FIELDS,
  TEMPLATE_SPEC,
  type CourseTemplate,
  type TemplateField
} from "@/features/lms/lms-template";

type Errors = Partial<Record<TemplateField | "_", string>>;

/** Number inputs are kept as text while typing, then read as numbers on save. */
type Draft = Omit<CourseTemplate, "description_min_chars" | "outcomes_min" | "outcomes_max" | "min_sections" | "min_lessons" | "required_lessons" | "minimum_price"> & {
  description_min_chars: string;
  outcomes_min: string;
  outcomes_max: string;
  min_sections: string;
  min_lessons: string;
  required_lessons: string;
  minimum_price: string;
};

const NUMBER_FIELDS = ["description_min_chars", "outcomes_min", "outcomes_max", "min_sections", "min_lessons", "required_lessons", "minimum_price"] as const;

function toDraft(template: CourseTemplate): Draft {
  const draft = { ...template } as unknown as Draft;
  for (const field of NUMBER_FIELDS) draft[field] = String(template[field]);
  return draft;
}

function fromDraft(draft: Draft): Record<string, unknown> {
  const values: Record<string, unknown> = { ...draft };
  for (const field of NUMBER_FIELDS) {
    const text = draft[field].trim();
    values[field] = text === "" ? Number.NaN : Number(text);
  }
  return values;
}

const FIELD_LABELS: Partial<Record<string, string>> = Object.fromEntries(
  TEMPLATE_FIELDS.map((field) => [field, TEMPLATE_SPEC[field].label])
);

export function LmsCourseTemplateForm({ initial, updatedAt }: { initial: CourseTemplate; updatedAt: string | null }) {
  const [saved, setSaved] = useState<CourseTemplate>(initial);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [lastSaved, setLastSaved] = useState(updatedAt);

  /** Only fields that differ from what is saved are sent. */
  const changes = useMemo(() => {
    const now = fromDraft(draft);
    const diff: Record<string, unknown> = {};
    for (const field of TEMPLATE_FIELDS) {
      const before = saved[field];
      const after = field === "default_sections" ? (now[field] as string[]).map((s) => s.trim()).filter(Boolean) : now[field];
      if (JSON.stringify(before) !== JSON.stringify(after)) diff[field] = after;
    }
    return diff;
  }, [draft, saved]);
  const dirty = Object.keys(changes).length > 0;

  function set<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field as TemplateField] ? { ...current, [field]: undefined } : current));
    setStatus(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || busy) return;
    const parsed = parseTemplateInput(changes, saved);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setStatus({ kind: "error", text: "Check the highlighted fields." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch("/api/lms/admin/course-template", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.values)
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        errors?: Errors;
        changed?: string[];
        template?: CourseTemplate & { updated_at?: string };
      };
      if (!response.ok || data.ok === false || !data.template) {
        setErrors(data.errors ?? {});
        setStatus({ kind: "error", text: data.message ?? "Unable to save the template." });
        return;
      }
      const { updated_at: stamp, ...template } = data.template;
      setSaved(template);
      setDraft(toDraft(template));
      setErrors({});
      setLastSaved(stamp ?? null);
      const names = (data.changed ?? []).map((field) => FIELD_LABELS[field] ?? field);
      setStatus({ kind: "ok", text: names.length ? `Saved. Changed: ${names.join(", ")}.` : "Nothing changed." });
    } catch {
      setStatus({ kind: "error", text: "Network problem. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  function numberField(field: (typeof NUMBER_FIELDS)[number], hint?: string, step = "1") {
    const id = `lms-template-${field}`;
    const error = errors[field];
    return (
      <label className="ops-lms-field" htmlFor={id}>
        <span>{TEMPLATE_SPEC[field].label}</span>
        <input
          id={id}
          className="ops-lms-input"
          type="number"
          inputMode={step === "1" ? "numeric" : "decimal"}
          step={step}
          value={draft[field]}
          onChange={(event) => set(field, event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        />
        {hint && !error ? <small id={`${id}-hint`}>{hint}</small> : null}
        {error ? (
          <p id={`${id}-error`} className="ops-lms-error">
            {error}
          </p>
        ) : null}
      </label>
    );
  }

  function checkField(field: "who_its_for_required" | "thumbnail_required" | "free_preview_required" | "exercises_required" | "downloads_required" | "free_courses_allowed", hint: string) {
    return (
      <label className="ops-lms-check">
        <input type="checkbox" checked={draft[field]} onChange={(event) => set(field, event.target.checked)} />
        <span>
          <strong>{TEMPLATE_SPEC[field].label}</strong>
          <br />
          <small style={{ color: "var(--lms-muted)" }}>{hint}</small>
        </span>
      </label>
    );
  }

  function card(title: string, description: string, children: ReactNode) {
    return (
      <div role="region" className="ops-lms-card">
        <h2>{title}</h2>
        <p>{description}</p>
        <div className="ops-lms-form-grid">{children}</div>
      </div>
    );
  }

  return (
    <form className="ops-lms" onSubmit={save} noValidate>
      {card(
        "Template",
        "Every new course is checked against these rules before it can be sent for review.",
        <label className="ops-lms-field is-wide" htmlFor="lms-template-name">
          <span>{TEMPLATE_SPEC.name.label}</span>
          <input
            id="lms-template-name"
            className="ops-lms-input"
            value={draft.name}
            maxLength={160}
            onChange={(event) => set("name", event.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "lms-template-name-error" : undefined}
          />
          {errors.name ? (
            <p id="lms-template-name-error" className="ops-lms-error">
              {errors.name}
            </p>
          ) : null}
        </label>
      )}

      {card(
        "Course details",
        "What creators must fill in on the details tab.",
        <>
          {numberField("description_min_chars", "0 means no minimum.")}
          <div />
          {numberField("outcomes_min", "Fewest \"What you'll learn\" points.")}
          {numberField("outcomes_max", "Most \"What you'll learn\" points.")}
          {checkField("who_its_for_required", "Creators must say who the course is for.")}
          {checkField("thumbnail_required", "A cover image is needed before review.")}
        </>
      )}

      {card(
        "Structure",
        "Sections and lessons a course needs.",
        <>
          <div className="ops-lms-field is-wide">
            <span>{TEMPLATE_SPEC.default_sections.label}</span>
            <small>New courses start with these sections. Up to 20.</small>
            <div className="ops-lms-sections">
              {draft.default_sections.map((section, index) => (
                <div className="ops-lms-section-row" key={index}>
                  <input
                    className="ops-lms-input"
                    value={section}
                    maxLength={90}
                    aria-label={`Default section ${index + 1}`}
                    onChange={(event) => {
                      const next = [...draft.default_sections];
                      next[index] = event.target.value;
                      set("default_sections", next);
                    }}
                  />
                  <button
                    type="button"
                    className="ops-lms-icon-btn"
                    aria-label={`Remove default section ${index + 1}`}
                    onClick={() => set("default_sections", draft.default_sections.filter((_, i) => i !== index))}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className="ops-lms-btn ops-lms-btn--ghost"
                  disabled={draft.default_sections.length >= 20}
                  onClick={() => set("default_sections", [...draft.default_sections, ""])}
                >
                  <Plus aria-hidden="true" width={16} height={16} /> Add section
                </button>
              </div>
            </div>
            {errors.default_sections ? <p className="ops-lms-error">{errors.default_sections}</p> : null}
          </div>
          {numberField("min_sections")}
          {numberField("min_lessons")}
          {numberField("required_lessons", "Lessons a learner must finish. Not more than minimum lessons.")}
          <div />
          {checkField("free_preview_required", "At least one lesson anyone can preview.")}
          {checkField("exercises_required", "Every section has at least one lesson with an exercise.")}
          {checkField("downloads_required", "At least one downloadable file.")}
        </>
      )}

      {card(
        "Pricing",
        "Prices are in rupees. Paid checkout comes later; the price is stored now.",
        <>
          {checkField("free_courses_allowed", "Creators may publish free courses.")}
          {numberField("minimum_price", "Lowest price for a paid course.", "0.01")}
        </>
      )}

      {card(
        "Approval",
        "Who signs a course off, and when.",
        <>
          <label className="ops-lms-field" htmlFor="lms-template-approval">
            <span>{TEMPLATE_SPEC.approval_mode.label}</span>
            <select
              id="lms-template-approval"
              className="ops-lms-select"
              value={draft.approval_mode}
              onChange={(event) => set("approval_mode", event.target.value as CourseTemplate["approval_mode"])}
            >
              {Object.entries(APPROVAL_MODE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="ops-lms-field" htmlFor="lms-template-frequency">
            <span>{TEMPLATE_SPEC.review_frequency.label}</span>
            <select
              id="lms-template-frequency"
              className="ops-lms-select"
              value={draft.review_frequency}
              onChange={(event) => set("review_frequency", event.target.value as CourseTemplate["review_frequency"])}
            >
              {Object.entries(REVIEW_FREQUENCY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      <div className="ops-lms-savebar">
        {status ? (
          <p role="status" className={`ops-lms-status ops-lms-status--${status.kind}`}>
            {status.text}
          </p>
        ) : (
          <p className="ops-lms-status" style={{ color: "var(--lms-muted)", fontWeight: 500 }}>
            {dirty ? "You have unsaved changes." : lastSaved ? `Last saved ${new Date(lastSaved).toLocaleString("en-IN")}` : "No changes."}
          </p>
        )}
        <button
          type="button"
          className="ops-lms-btn ops-lms-btn--ghost"
          disabled={!dirty || busy}
          onClick={() => {
            setDraft(toDraft(saved));
            setErrors({});
            setStatus(null);
          }}
        >
          Discard changes
        </button>
        <button type="submit" className="ops-lms-btn" disabled={!dirty || busy}>
          {busy ? "Saving…" : "Save template"}
        </button>
      </div>
    </form>
  );
}
