"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Circle } from "lucide-react";
import { checklistDone, courseChecklist } from "@/features/lms/lms-checklist";
import { courseStateLabel, courseStateTone, REVIEW_STEP_LABELS, type LmsCourseDetail, type LmsOption, type LmsReviewStep } from "@/features/lms/lms-course-types";
import { lmsDateTime } from "@/features/lms/lms-format";
import { LmsCourseWorkflow } from "@/features/lms/lms-course-workflow";
import { LmsCurriculum } from "@/features/lms/lms-curriculum";
import { confirmFile, LmsFileList, LmsUploadButton } from "@/features/lms/lms-file-widgets";
import { teachApi } from "@/features/lms/lms-teach-client";
import type { CourseTemplate } from "@/features/lms/lms-template";
import { lmsConfirm } from "@/features/lms/lms-dialog";

type Tab = "details" | "outcomes" | "curriculum" | "files" | "pricing";
type Notify = (kind: "ok" | "error", text: string) => void;

const TABS: { key: Tab; label: string }[] = [
  { key: "details", label: "Details" },
  { key: "outcomes", label: "What you'll learn" },
  { key: "curriculum", label: "Curriculum" },
  { key: "files", label: "Files" },
  { key: "pricing", label: "Pricing and access" }
];

const FIELD_LABELS: Record<string, string> = {
  title: "title",
  slug: "web address",
  category_id: "category",
  level_id: "level",
  description: "description",
  who_its_for: "who it's for",
  is_free: "free or paid",
  price: "price",
  access_type: "access",
  access_months: "access months"
};

function changedText(changed: unknown): string {
  const list = Array.isArray(changed) ? changed.map((key) => FIELD_LABELS[String(key)] ?? String(key)) : [];
  return list.length ? `Saved: ${list.join(", ")}.` : "Nothing changed.";
}

export function LmsCourseEditor({
  initial,
  template,
  categories,
  levels
}: {
  initial: LmsCourseDetail;
  template: CourseTemplate;
  categories: LmsOption[];
  levels: LmsOption[];
}) {
  const router = useRouter();
  const [course, setCourse] = useState(initial);
  const [tab, setTab] = useState<Tab>("details");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const checklist = useMemo(() => courseChecklist(course, template), [course, template]);
  const done = checklistDone(checklist);

  const notify: Notify = (kind, text) => setMessage({ kind, text });

  async function duplicate() {
    if (!(await lmsConfirm({ title: `Make a copy of ${course.title}?`, text: "Files and the thumbnail are not copied.", confirm: "Make a copy" }))) return;
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}/duplicate`, "POST", {});
    setBusy(false);
    if (!result.ok) return notify("error", result.message);
    router.push(`/ops/lms/teach/courses/${String(result.data.id)}`);
  }

  async function discardDraft() {
    if (!(await lmsConfirm({ title: "Throw away your draft changes?", text: "The live version stays as it is.", confirm: "Discard changes", danger: true }))) return;
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}/discard-draft`, "POST", {});
    setBusy(false);
    if (result.course) setCourse(result.course);
    notify(result.ok ? "ok" : "error", result.ok ? "Draft changes discarded." : result.message);
  }

  async function discard() {
    if (!(await lmsConfirm({ title: `Discard ${course.title}?`, text: "Its lessons and files are deleted. This can't be undone.", confirm: "Discard course", danger: true }))) return;
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}/discard`, "POST", {});
    setBusy(false);
    if (!result.ok) return notify("error", result.message);
    router.push("/ops/lms/teach/courses");
    router.refresh();
  }

  return (
    <div className="ops-lms ops-lms-editor">
      <div className="ops-lms-editor-head">
        <div style={{ minWidth: 0 }}>
          <p className="ops-lms-crumb">
            <Link href="/ops/lms/teach/courses">My courses</Link> / Edit
          </p>
          <h2 className="ops-lms-editor-title">{course.title}</h2>
          <p className="ops-lms-muted" style={{ margin: 0 }}>
            <span className={`ops-lms-chip ops-lms-chip--status-${courseStateTone(course)}`}>{courseStateLabel(course)}</span>{" "}
            Version {course.version_no}
            {course.live_version_no && course.live_version_no !== course.version_no ? ` (live: version ${course.live_version_no})` : ""}
          </p>
        </div>
        <div className="ops-lms-actions">
          <Link className="ops-lms-btn ops-lms-btn--ghost" href={`/ops/lms/teach/courses/${course.id}/preview`} style={{ textDecoration: "none" }}>
            Preview as student
          </Link>
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={busy} onClick={() => void duplicate()}>
            Duplicate
          </button>
          {!course.is_published_before && course.editable ? (
            <button type="button" className="ops-lms-btn ops-lms-btn--danger" disabled={busy} onClick={() => void discard()}>
              Discard
            </button>
          ) : null}
          {course.is_published_before && course.editable ? (
            <button type="button" className="ops-lms-btn ops-lms-btn--danger" disabled={busy} onClick={() => void discardDraft()}>
              Discard draft changes
            </button>
          ) : null}
        </div>
      </div>

      {course.draft_status === "changes_requested" && course.review?.status === "changes_requested" ? (
        <div className="ops-lms-note ops-lms-note--review" role="note">
          <strong>The reviewer asked for changes:</strong> {course.review.note}
          <br />
          <small>Make the changes, then send it for review again. Every step is in Review history below.</small>
        </div>
      ) : null}
      {!course.editable ? (
        <div className="ops-lms-note" role="note">
          {course.draft_status === "pending_review"
            ? "This course is waiting for review, so it can't be changed right now."
            : course.status === "archived"
              ? "This course is archived, so it can't be changed."
              : "This is the live version. Use \"Make changes\" to start a draft."}
        </div>
      ) : null}

      <p
        className={`ops-lms-status ${message ? `ops-lms-status--${message.kind}` : ""}`}
        role={message?.kind === "error" ? "alert" : "status"}
        aria-live="polite"
      >
        {message?.text ?? ""}
      </p>

      <div className="ops-lms-editor-grid">
        <div style={{ minWidth: 0, display: "grid", gap: 16, alignContent: "start" }}>
          <div className="ops-lms-tabs" role="tablist" aria-label="Course editor">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                id={`lms-tab-${item.key}`}
                aria-controls={`lms-panel-${item.key}`}
                aria-selected={tab === item.key}
                className="ops-lms-tab"
                onClick={() => {
                  setTab(item.key);
                  setMessage(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`lms-panel-${tab}`} aria-labelledby={`lms-tab-${tab}`}>
            {tab === "details" ? (
              <DetailsTab course={course} categories={categories} levels={levels} onCourse={setCourse} onMessage={notify} />
            ) : null}
            {tab === "outcomes" ? <OutcomesTab course={course} template={template} onCourse={setCourse} onMessage={notify} /> : null}
            {tab === "curriculum" ? <LmsCurriculum course={course} onCourse={setCourse} onMessage={notify} /> : null}
            {tab === "files" ? (
              <div role="region" className="ops-lms-card" aria-labelledby="lms-files-heading">
                <h2 id="lms-files-heading">Course files</h2>
                <p>Files for the whole course, such as a workbook. Files for one lesson are added on that lesson in Curriculum.</p>
                <LmsFileList files={course.course_files} editable={course.editable} onCourse={setCourse} onMessage={notify} emptyText="No course files yet." />
                {course.editable ? (
                  <div style={{ marginTop: 14 }}>
                    <LmsUploadButton
                      courseId={course.id}
                      purpose="file"
                      label="Upload file"
                      confirm={confirmFile(course.id, {})}
                      onCourse={setCourse}
                      onMessage={notify}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            {tab === "pricing" ? <PricingTab course={course} onCourse={setCourse} onMessage={notify} /> : null}
          </div>
        </div>

        <aside className="ops-lms-card ops-lms-checklist" aria-labelledby="lms-checklist-heading">
          <h2 id="lms-checklist-heading">Ready for review</h2>
          <LmsCourseWorkflow course={course} template={template} ready={done === checklist.length} onCourse={setCourse} onMessage={notify} />
          <p>
            {done} of {checklist.length} done.
          </p>
          <div className="ops-lms-meter" aria-hidden="true">
            <span style={{ width: `${checklist.length ? Math.round((done / checklist.length) * 100) : 0}%` }} />
          </div>
          <ul>
            {checklist.map((item) => (
              <li key={item.key} className={item.ok ? "is-ok" : ""}>
                {item.ok ? <CheckCircle2 aria-hidden="true" /> : <Circle aria-hidden="true" />}
                <span>
                  <span className="ops:sr-only">{item.ok ? "Done: " : "To do: "}</span>
                  {item.label}
                  {!item.ok && item.hint ? <small>{item.hint}</small> : null}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <LmsReviewHistory steps={course.review_history ?? []} />
    </div>
  );
}

/** Review history, as OAS: every step of every review request, newest first. */
function LmsReviewHistory({ steps }: { steps: LmsReviewStep[] }) {
  return (
    <div role="region" className="ops-lms-card ops-lms-review-history" aria-labelledby="lms-review-history">
      <details>
        <summary>
          <h2 id="lms-review-history">Review history ({steps.length})</h2>
        </summary>
      {steps.length === 0 ? (
        <p className="ops-lms-muted">Not sent for review yet.</p>
      ) : (
        <ol className="ops-lms-history-list">
          {steps.map((step, index) => (
            <li key={`${step.at}:${step.action}:${index}`}>
              <strong>{REVIEW_STEP_LABELS[step.action] ?? step.action}</strong>
              <span className="ops-lms-muted">
                {lmsDateTime(step.at)} · {step.who} · version {step.version_no}
              </span>
              {step.note ? <p className="ops-lms-history-note">{step.note}</p> : null}
            </li>
          ))}
        </ol>
      )}
      </details>
    </div>
  );
}

function DetailsTab({
  course,
  categories,
  levels,
  onCourse,
  onMessage
}: {
  course: LmsCourseDetail;
  categories: LmsOption[];
  levels: LmsOption[];
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: Notify;
}) {
  const editable = course.editable;
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    title: course.title,
    slug: course.slug,
    category_id: course.category_id ?? "",
    level_id: course.level_id ?? "",
    description: course.description ?? "",
    who_its_for: course.who_its_for ?? ""
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    const values: Record<string, unknown> = {};
    if (draft.title !== course.title) values.title = draft.title;
    if (draft.slug !== course.slug) values.slug = draft.slug;
    if (draft.category_id !== (course.category_id ?? "")) values.category_id = draft.category_id;
    if (draft.level_id !== (course.level_id ?? "")) values.level_id = draft.level_id;
    if (draft.description !== (course.description ?? "")) values.description = draft.description;
    if (draft.who_its_for !== (course.who_its_for ?? "")) values.who_its_for = draft.who_its_for;
    if (!Object.keys(values).length) return onMessage("ok", "Nothing changed.");
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}`, "PATCH", values);
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? changedText(result.data.changed) : result.message);
  }

  async function removeThumbnail() {
    if (!(await lmsConfirm({ title: "Remove the thumbnail?", confirm: "Remove", danger: true }))) return;
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}/thumbnail`, "DELETE");
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? "Thumbnail removed." : result.message);
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <form role="region" aria-labelledby="lms-details-heading" className="ops-lms-card" onSubmit={save} noValidate>
        <h2 id="lms-details-heading">Details</h2>
        <p>What learners see first. The description and &quot;Who it&apos;s for&quot; appear on the course page.</p>
        <div className="ops-lms-form-grid">
          <label className="ops-lms-field is-wide">
            <span>Course title</span>
            <input
              className="ops-lms-input"
              value={draft.title}
              maxLength={120}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <label className="ops-lms-field is-wide">
            <span>Web address</span>
            <input
              className="ops-lms-input"
              value={draft.slug}
              maxLength={80}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, slug: event.target.value.toLowerCase() })}
            />
            <small>a–z, 0–9 and dashes. The course page will be /courses/{draft.slug || "…"}</small>
          </label>
          <label className="ops-lms-field">
            <span>Category</span>
            <select
              className="ops-lms-select"
              value={draft.category_id}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, category_id: event.target.value })}
            >
              <option value="">Choose a category</option>
              {categories.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ops-lms-field">
            <span>Level</span>
            <select
              className="ops-lms-select"
              value={draft.level_id}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, level_id: event.target.value })}
            >
              <option value="">Choose a level</option>
              {levels.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ops-lms-field is-wide">
            <span>Description</span>
            <textarea
              className="ops-lms-input ops-lms-textarea"
              rows={8}
              maxLength={20000}
              value={draft.description}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
            <small>{draft.description.trim().length.toLocaleString("en-IN")} characters</small>
          </label>
          <label className="ops-lms-field is-wide">
            <span>Who it&apos;s for</span>
            <textarea
              className="ops-lms-input ops-lms-textarea"
              rows={3}
              maxLength={2000}
              value={draft.who_its_for}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, who_its_for: event.target.value })}
            />
          </label>
          {editable ? (
            <div className="is-wide">
              <button type="submit" className="ops-lms-btn" disabled={busy}>
                Save details
              </button>
            </div>
          ) : null}
        </div>
      </form>

      <div role="region" aria-labelledby="lms-thumb-heading" className="ops-lms-card">
        <h2 id="lms-thumb-heading">Thumbnail</h2>
        <p>Shown on course cards. A 16:9 image looks best.</p>
        <div className="ops-lms-thumb-row">
          <div className="ops-lms-thumb">
            {course.thumbnail_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage
              <img src={course.thumbnail_url} alt={`Thumbnail for ${course.title}`} />
            ) : (
              <span className="ops-lms-muted">No thumbnail</span>
            )}
          </div>
          {editable ? (
            <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
              <LmsUploadButton
                courseId={course.id}
                purpose="thumbnail"
                label={course.thumbnail_path ? "Replace image" : "Upload image"}
                disabled={busy}
                confirm={(path) => teachApi(`/api/lms/teach/courses/${course.id}/thumbnail`, "PUT", { path })}
                onCourse={onCourse}
                onMessage={onMessage}
              />
              {course.thumbnail_path ? (
                <div>
                  <button type="button" className="ops-lms-icon-btn ops-lms-icon-btn--danger" disabled={busy} onClick={() => void removeThumbnail()}>
                    Remove thumbnail
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function OutcomesTab({
  course,
  template,
  onCourse,
  onMessage
}: {
  course: LmsCourseDetail;
  template: CourseTemplate;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: Notify;
}) {
  const editable = course.editable;
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const atMax = course.outcomes.length >= template.outcomes_max;

  async function run(url: string, method: "POST" | "PATCH" | "DELETE", body: unknown, done: string) {
    setBusy(true);
    const result = await teachApi(url, method, body);
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? done : result.message);
    return result.ok;
  }

  return (
    <div role="region" aria-labelledby="lms-outcomes-heading" className="ops-lms-card">
      <h2 id="lms-outcomes-heading">What you&apos;ll learn</h2>
      <p>
        Short points on what learners can do after the course. The course template asks for {template.outcomes_min} to{" "}
        {template.outcomes_max}; you have {course.outcomes.length}.
      </p>
      {course.outcomes.length === 0 ? <p className="ops-lms-muted">No points yet.</p> : null}
      <ol className="ops-lms-outcomes">
        {course.outcomes.map((outcome, index) => (
          <li key={outcome.id}>
            {editing?.id === outcome.id ? (
              <form
                className="ops-lms-inline-edit"
                style={{ flex: 1 }}
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (await run(`/api/lms/teach/outcomes/${outcome.id}`, "PATCH", { text: editing.text }, "Point saved.")) setEditing(null);
                }}
              >
                <label className="ops-lms-field" style={{ flex: 1 }}>
                  <span className="ops:sr-only">Point</span>
                  <input
                    className="ops-lms-input"
                    value={editing.text}
                    maxLength={120}
                    autoFocus
                    onChange={(event) => setEditing({ id: outcome.id, text: event.target.value })}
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
              </form>
            ) : (
              <>
                <span style={{ flex: 1, minWidth: 0 }}>{outcome.outcome_text}</span>
                {editable ? (
                  <span className="ops-lms-actions">
                    <button
                      type="button"
                      className="ops-lms-icon-btn"
                      aria-label={`Move "${outcome.outcome_text}" up`}
                      disabled={busy || index === 0}
                      onClick={() => void run(`/api/lms/teach/outcomes/${outcome.id}/move`, "POST", { direction: "up" }, "Point moved.")}
                    >
                      <ArrowUp aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="ops-lms-icon-btn"
                      aria-label={`Move "${outcome.outcome_text}" down`}
                      disabled={busy || index === course.outcomes.length - 1}
                      onClick={() => void run(`/api/lms/teach/outcomes/${outcome.id}/move`, "POST", { direction: "down" }, "Point moved.")}
                    >
                      <ArrowDown aria-hidden="true" />
                    </button>
                    <button type="button" className="ops-lms-icon-btn" disabled={busy} onClick={() => setEditing({ id: outcome.id, text: outcome.outcome_text })}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ops-lms-icon-btn ops-lms-icon-btn--danger"
                      disabled={busy}
                      onClick={async () => {
                        if (await lmsConfirm({ title: "Delete this point?", text: outcome.outcome_text, confirm: "Delete", danger: true })) {
                          void run(`/api/lms/teach/outcomes/${outcome.id}`, "DELETE", undefined, "Point deleted.");
                        }
                      }}
                    >
                      Delete
                    </button>
                  </span>
                ) : null}
              </>
            )}
          </li>
        ))}
      </ol>
      {editable ? (
        <form
          className="ops-lms-add"
          style={{ marginTop: 14 }}
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const clean = text.trim();
            if (!clean) return onMessage("error", "Write the point first.");
            if (await run(`/api/lms/teach/courses/${course.id}/outcomes`, "POST", { text: clean }, "Point added.")) setText("");
          }}
        >
          <label className="ops-lms-field" style={{ flex: "1 1 280px" }}>
            <span>New point</span>
            <input className="ops-lms-input" value={text} maxLength={120} onChange={(event) => setText(event.target.value)} />
            {atMax ? <small>You have the most points the course template allows.</small> : null}
          </label>
          <button type="submit" className="ops-lms-btn ops-lms-btn--align" disabled={busy || atMax}>
            Add point
          </button>
        </form>
      ) : null}
    </div>
  );
}

function PricingTab({ course, onCourse, onMessage }: { course: LmsCourseDetail; onCourse: (course: LmsCourseDetail) => void; onMessage: Notify }) {
  const editable = course.editable;
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    is_free: course.is_free,
    price: course.is_free ? "" : String(course.price),
    access_type: course.access_type,
    access_months: course.access_months === null ? "" : String(course.access_months)
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    const values: Record<string, unknown> = {};
    if (draft.is_free !== course.is_free) values.is_free = draft.is_free;
    if (!draft.is_free) {
      const price = draft.price.trim();
      if (!/^\d{1,7}(\.\d{1,2})?$/.test(price)) return onMessage("error", "Enter the price in rupees, like 1499 or 1499.50.");
      if (Number(price) !== course.price || draft.is_free !== course.is_free) values.price = Number(price);
    }
    if (draft.access_type !== course.access_type) values.access_type = draft.access_type;
    if (draft.access_type === "fixed") {
      const months = draft.access_months.trim();
      if (!/^\d{1,3}$/.test(months) || Number(months) < 1 || Number(months) > 120) {
        return onMessage("error", "Enter access months from 1 to 120.");
      }
      if (Number(months) !== course.access_months) values.access_months = Number(months);
    }
    if (!Object.keys(values).length) return onMessage("ok", "Nothing changed.");
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}`, "PATCH", values);
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? changedText(result.data.changed) : result.message);
  }

  return (
    <form role="region" aria-labelledby="lms-pricing-heading" className="ops-lms-card" onSubmit={save} noValidate>
      <h2 id="lms-pricing-heading">Pricing and access</h2>
      <p>The price learners pay and how long they keep the course.</p>
      <div className="ops-lms-form-grid">
        <fieldset className="ops-lms-fieldset is-wide" disabled={!editable}>
          <legend>Price</legend>
          <label className="ops-lms-check">
            <input type="radio" name="lms-price" checked={!draft.is_free} onChange={() => setDraft({ ...draft, is_free: false })} />
            <span>Paid</span>
          </label>
          <label className="ops-lms-check">
            <input type="radio" name="lms-price" checked={draft.is_free} onChange={() => setDraft({ ...draft, is_free: true })} />
            <span>Free</span>
          </label>
        </fieldset>
        {!draft.is_free ? (
          <label className="ops-lms-field">
            <span>Price (₹)</span>
            <input
              className="ops-lms-input"
              inputMode="decimal"
              value={draft.price}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, price: event.target.value.replace(/[^\d.]/g, "").slice(0, 10) })}
            />
          </label>
        ) : null}
        <fieldset className="ops-lms-fieldset is-wide" disabled={!editable}>
          <legend>Access</legend>
          <label className="ops-lms-check">
            <input type="radio" name="lms-access" checked={draft.access_type === "lifetime"} onChange={() => setDraft({ ...draft, access_type: "lifetime" })} />
            <span>Lifetime</span>
          </label>
          <label className="ops-lms-check">
            <input type="radio" name="lms-access" checked={draft.access_type === "fixed"} onChange={() => setDraft({ ...draft, access_type: "fixed" })} />
            <span>A fixed number of months</span>
          </label>
        </fieldset>
        {draft.access_type === "fixed" ? (
          <label className="ops-lms-field">
            <span>Access months</span>
            <input
              className="ops-lms-input"
              inputMode="numeric"
              value={draft.access_months}
              disabled={!editable}
              onChange={(event) => setDraft({ ...draft, access_months: event.target.value.replace(/[^\d]/g, "").slice(0, 3) })}
            />
          </label>
        ) : null}
        {editable ? (
          <div className="is-wide">
            <button type="submit" className="ops-lms-btn" disabled={busy}>
              Save pricing
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}
