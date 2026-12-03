"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight } from "lucide-react";
import {
  LESSON_TYPE_LABELS,
  type LmsCourseDetail,
  type LmsLesson,
  type LmsLessonType,
  type LmsSection
} from "@/features/lms/lms-course-types";
import { confirmFile, LmsFileList, LmsUploadButton } from "@/features/lms/lms-file-widgets";
import { teachApi } from "@/features/lms/lms-teach-client";
import { LmsVideoPanel } from "@/features/lms/lms-video";
import { lmsConfirm } from "@/features/lms/lms-dialog";

type Notify = (kind: "ok" | "error", text: string) => void;

const LESSON_TYPES: LmsLessonType[] = ["article", "video", "exercise", "download"];

export function LmsCurriculum({
  course,
  onCourse,
  onMessage
}: {
  course: LmsCourseDetail;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: Notify;
}) {
  const [busy, setBusy] = useState(false);
  const [newSection, setNewSection] = useState("");
  const [openLesson, setOpenLesson] = useState<string | null>(null);
  const editable = course.editable;

  async function run(url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown, done: string) {
    setBusy(true);
    const result = await teachApi(url, method, body);
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? done : result.message);
    return result.ok;
  }

  async function addSection(event: FormEvent) {
    event.preventDefault();
    const title = newSection.trim();
    if (!title) return onMessage("error", "Give the section a title.");
    if (await run(`/api/lms/teach/courses/${course.id}/sections`, "POST", { title }, `Added section "${title}".`)) setNewSection("");
  }

  return (
    <div className="ops-lms-curriculum">
      {course.sections.length === 0 ? <p className="ops-lms-muted">No sections yet. Add the first one below.</p> : null}
      {course.sections.map((section, index) => (
        <SectionCard
          key={section.id}
          course={course}
          section={section}
          first={index === 0}
          last={index === course.sections.length - 1}
          busy={busy}
          run={run}
          openLesson={openLesson}
          setOpenLesson={setOpenLesson}
          onCourse={onCourse}
          onMessage={onMessage}
        />
      ))}
      {editable ? (
        <form className="ops-lms-add ops-lms-card" onSubmit={addSection} noValidate>
          <label className="ops-lms-field" style={{ flex: "1 1 260px" }}>
            <span>New section</span>
            <input className="ops-lms-input" value={newSection} maxLength={80} onChange={(event) => setNewSection(event.target.value)} />
          </label>
          <button type="submit" className="ops-lms-btn ops-lms-btn--align" disabled={busy}>
            Add section
          </button>
        </form>
      ) : null}
    </div>
  );
}

function SectionCard({
  course,
  section,
  first,
  last,
  busy,
  run,
  openLesson,
  setOpenLesson,
  onCourse,
  onMessage
}: {
  course: LmsCourseDetail;
  section: LmsSection;
  first: boolean;
  last: boolean;
  busy: boolean;
  run: (url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown, done: string) => Promise<boolean>;
  openLesson: string | null;
  setOpenLesson: (id: string | null) => void;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: Notify;
}) {
  const editable = course.editable;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(section.title);
  const [description, setDescription] = useState(section.description ?? "");
  const [newLesson, setNewLesson] = useState<{ type: LmsLessonType; title: string }>({ type: "article", title: "" });

  return (
    <div role="region" className="ops-lms-card ops-lms-section" aria-label={`Section: ${section.title}`}>
      <div className="ops-lms-section-head">
        {editing ? (
          <form
            className="ops-lms-inline-edit"
            style={{ flex: 1 }}
            onSubmit={async (event) => {
              event.preventDefault();
              if (await run(`/api/lms/teach/sections/${section.id}`, "PATCH", { title, description }, "Section saved.")) setEditing(false);
            }}
          >
            <label className="ops-lms-field" style={{ flex: "1 1 220px" }}>
              <span>Section title</span>
              <input className="ops-lms-input" value={title} maxLength={80} autoFocus onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="ops-lms-field" style={{ flex: "2 1 260px" }}>
              <span>Description (optional)</span>
              <input className="ops-lms-input" value={description} maxLength={2000} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <button type="submit" className="ops-lms-btn ops-lms-btn--align" disabled={busy}>
              Save
            </button>
            <button
              type="button"
              className="ops-lms-btn ops-lms-btn--ghost ops-lms-btn--align"
              onClick={() => {
                setEditing(false);
                setTitle(section.title);
                setDescription(section.description ?? "");
              }}
            >
              Cancel
            </button>
          </form>
        ) : (
          <>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h3>{section.title}</h3>
              {section.description ? <p className="ops-lms-muted">{section.description}</p> : null}
            </div>
            {editable ? (
              <span className="ops-lms-actions">
                <button
                  type="button"
                  className="ops-lms-icon-btn"
                  aria-label={`Move section ${section.title} up`}
                  disabled={busy || first}
                  onClick={() => void run(`/api/lms/teach/sections/${section.id}/move`, "POST", { direction: "up" }, "Section moved.")}
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ops-lms-icon-btn"
                  aria-label={`Move section ${section.title} down`}
                  disabled={busy || last}
                  onClick={() => void run(`/api/lms/teach/sections/${section.id}/move`, "POST", { direction: "down" }, "Section moved.")}
                >
                  <ArrowDown aria-hidden="true" />
                </button>
                <button type="button" className="ops-lms-icon-btn" disabled={busy} onClick={() => setEditing(true)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="ops-lms-icon-btn ops-lms-icon-btn--danger"
                  disabled={busy}
                  onClick={async () => {
                    const count = section.lessons.length;
                    const text = count ? `Its ${count} lesson${count === 1 ? " is" : "s are"} deleted too.` : undefined;
                    if (await lmsConfirm({ title: `Delete section ${section.title}?`, text, confirm: "Delete section", danger: true })) void run(`/api/lms/teach/sections/${section.id}`, "DELETE", undefined, "Section deleted.");
                  }}
                >
                  Delete
                </button>
              </span>
            ) : null}
          </>
        )}
      </div>

      <ol className="ops-lms-lessons">
        {section.lessons.map((lesson, index) => (
          <li key={lesson.id}>
            <div className="ops-lms-lesson-row">
              <button
                type="button"
                className="ops-lms-lesson-toggle"
                aria-expanded={openLesson === lesson.id}
                onClick={() => setOpenLesson(openLesson === lesson.id ? null : lesson.id)}
              >
                {openLesson === lesson.id ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                <span className={`ops-lms-chip ops-lms-chip--type ops-lms-chip--${lesson.type}`}>{LESSON_TYPE_LABELS[lesson.type]}</span>
                <span className="ops-lms-lesson-title">{lesson.title}</span>
                {lesson.is_free_preview ? <span className="ops-lms-chip ops-lms-chip--ok">Free preview</span> : null}
                {!lesson.is_required ? <span className="ops-lms-chip ops-lms-chip--muted">Optional</span> : null}
              </button>
              {editable ? (
                <span className="ops-lms-actions">
                  <button
                    type="button"
                    className="ops-lms-icon-btn"
                    aria-label={`Move lesson ${lesson.title} up`}
                    disabled={busy || index === 0}
                    onClick={() => void run(`/api/lms/teach/lessons/${lesson.id}/move`, "POST", { direction: "up" }, "Lesson moved.")}
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="ops-lms-icon-btn"
                    aria-label={`Move lesson ${lesson.title} down`}
                    disabled={busy || index === section.lessons.length - 1}
                    onClick={() => void run(`/api/lms/teach/lessons/${lesson.id}/move`, "POST", { direction: "down" }, "Lesson moved.")}
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="ops-lms-icon-btn ops-lms-icon-btn--danger"
                    disabled={busy}
                    onClick={async () => {
                      if (await lmsConfirm({ title: `Delete lesson ${lesson.title}?`, confirm: "Delete lesson", danger: true })) {
                        void run(`/api/lms/teach/lessons/${lesson.id}`, "DELETE", undefined, "Lesson deleted.");
                      }
                    }}
                  >
                    Delete
                  </button>
                </span>
              ) : null}
            </div>
            {openLesson === lesson.id ? (
              <LessonEditor key={`${lesson.id}-${course.updated_at}`} course={course} lesson={lesson} busy={busy} run={run} onCourse={onCourse} onMessage={onMessage} />
            ) : null}
          </li>
        ))}
      </ol>
      {section.lessons.length === 0 ? <p className="ops-lms-muted">No lessons in this section yet.</p> : null}

      {editable ? (
        <form
          className="ops-lms-add ops-lms-add-lesson"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const lessonTitle = newLesson.title.trim();
            if (!lessonTitle) return onMessage("error", "Give the lesson a title.");
            if (
              await run(
                `/api/lms/teach/sections/${section.id}/lessons`,
                "POST",
                { type: newLesson.type, title: lessonTitle },
                `Added lesson "${lessonTitle}".`
              )
            ) {
              setNewLesson({ type: newLesson.type, title: "" });
            }
          }}
        >
          <label className="ops-lms-field">
            <span>Lesson type</span>
            <select
              className="ops-lms-select"
              value={newLesson.type}
              onChange={(event) => setNewLesson({ ...newLesson, type: event.target.value as LmsLessonType })}
            >
              {LESSON_TYPES.map((type) => (
                <option key={type} value={type}>
                  {LESSON_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
          <label className="ops-lms-field" style={{ flex: "1 1 240px" }}>
            <span>New lesson title</span>
            <input
              className="ops-lms-input"
              value={newLesson.title}
              maxLength={120}
              onChange={(event) => setNewLesson({ ...newLesson, title: event.target.value })}
            />
          </label>
          <button type="submit" className="ops-lms-btn ops-lms-btn--align" disabled={busy}>
            Add lesson
          </button>
        </form>
      ) : null}
    </div>
  );
}

function LessonEditor({
  course,
  lesson,
  busy,
  run,
  onCourse,
  onMessage
}: {
  course: LmsCourseDetail;
  lesson: LmsLesson;
  busy: boolean;
  run: (url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown, done: string) => Promise<boolean>;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: Notify;
}) {
  const editable = course.editable;
  const [draft, setDraft] = useState({
    title: lesson.title,
    lesson_type: lesson.type,
    section_id: lesson.section_id,
    minutes: lesson.duration_seconds === null ? "" : String(Math.round(lesson.duration_seconds / 60)),
    is_required: lesson.is_required,
    is_free_preview: lesson.is_free_preview,
    body: lesson.body ?? ""
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    const minutes = draft.minutes.trim();
    if (minutes && (!/^\d+$/.test(minutes) || Number(minutes) > 1440)) {
      return onMessage("error", "Duration is whole minutes, up to 1440.");
    }
    const values: Record<string, unknown> = {};
    if (draft.title !== lesson.title) values.title = draft.title;
    if (draft.lesson_type !== lesson.type) values.lesson_type = draft.lesson_type;
    if (draft.section_id !== lesson.section_id) values.section_id = draft.section_id;
    const seconds = minutes ? Number(minutes) * 60 : null;
    if (seconds !== lesson.duration_seconds) values.duration_seconds = seconds;
    if (draft.is_required !== lesson.is_required) values.is_required = draft.is_required;
    if (draft.is_free_preview !== lesson.is_free_preview) values.is_free_preview = draft.is_free_preview;
    if (draft.body !== (lesson.body ?? "")) values.body = draft.body;
    if (!Object.keys(values).length) return onMessage("ok", "Nothing changed.");
    await run(`/api/lms/teach/lessons/${lesson.id}`, "PATCH", values, `Saved "${draft.title.trim() || lesson.title}".`);
  }

  const files = lesson.files;
  return (
    <div className="ops-lms-lesson-editor">
      <form onSubmit={save} noValidate className="ops-lms-form-grid">
        <label className="ops-lms-field">
          <span>Lesson title</span>
          <input
            className="ops-lms-input"
            value={draft.title}
            maxLength={120}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </label>
        <label className="ops-lms-field">
          <span>Lesson type</span>
          <select
            className="ops-lms-select"
            value={draft.lesson_type}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, lesson_type: event.target.value as LmsLessonType })}
          >
            {LESSON_TYPES.map((type) => (
              <option key={type} value={type}>
                {LESSON_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <label className="ops-lms-field">
          <span>Section</span>
          <select
            className="ops-lms-select"
            value={draft.section_id}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, section_id: event.target.value })}
          >
            {course.sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.title}
              </option>
            ))}
          </select>
        </label>
        <label className="ops-lms-field">
          <span>Duration (minutes, optional)</span>
          <input
            className="ops-lms-input"
            inputMode="numeric"
            value={draft.minutes}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, minutes: event.target.value.replace(/[^\d]/g, "").slice(0, 4) })}
          />
        </label>
        <label className="ops-lms-check">
          <input
            type="checkbox"
            checked={draft.is_required}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, is_required: event.target.checked })}
          />
          <span>
            <strong>Required</strong>
            <br />
            <small className="ops-lms-hint">Learners must finish it to complete the course.</small>
          </span>
        </label>
        <label className="ops-lms-check">
          <input
            type="checkbox"
            checked={draft.is_free_preview}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, is_free_preview: event.target.checked })}
          />
          <span>
            <strong>Free preview</strong>
            <br />
            <small className="ops-lms-hint">Anyone can open it before getting the course.</small>
          </span>
        </label>

        {draft.lesson_type === "video" && lesson.type !== "video" ? (
          <div className="ops-lms-note is-wide" role="note">
            Save the lesson as a video lesson, then upload its video here.
          </div>
        ) : null}
        <label className="ops-lms-field is-wide">
          <span>{draft.lesson_type === "article" ? "Lesson text" : "Notes for learners (optional)"}</span>
          <textarea
            className="ops-lms-input ops-lms-textarea"
            rows={draft.lesson_type === "article" ? 10 : 4}
            maxLength={50000}
            value={draft.body}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
          />
          <small className="ops-lms-hint">{draft.body.length.toLocaleString("en-IN")} / 50,000 characters</small>
        </label>

        {editable ? (
          <div className="is-wide">
            <button type="submit" className="ops-lms-btn" disabled={busy}>
              Save lesson
            </button>
          </div>
        ) : null}
      </form>

      {lesson.type === "video" ? <LmsVideoPanel lesson={lesson} editable={editable} onCourse={onCourse} onMessage={onMessage} /> : null}

      {lesson.type === "article" || lesson.type === "download" ? (
        <div className="ops-lms-subcard">
          <h4>{lesson.type === "download" ? "Files to download" : "Attachments (optional)"}</h4>
          <LmsFileList files={files} editable={editable} onCourse={onCourse} onMessage={onMessage} emptyText="No files yet." />
          {editable ? (
            <LmsUploadButton
              courseId={course.id}
              purpose="file"
              label="Upload file"
              confirm={confirmFile(course.id, { lesson_id: lesson.id })}
              onCourse={onCourse}
              onMessage={onMessage}
            />
          ) : null}
        </div>
      ) : null}

      <LessonExercise key={`${lesson.id}:${lesson.instructions ?? ""}`} lesson={lesson} courseId={course.id} editable={editable} busy={busy} run={run} onCourse={onCourse} onMessage={onMessage} />
    </div>
  );
}

/**
 * "Exercise for this lesson" (as OAS): any lesson can have one — what students should do, plus
 * briefs or worksheets. On an Exercise lesson it is the lesson's content and can't be removed.
 */
function LessonExercise({
  lesson,
  courseId,
  editable,
  busy,
  run,
  onCourse,
  onMessage
}: {
  lesson: LmsLesson;
  courseId: string;
  editable: boolean;
  busy: boolean;
  run: (url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown, done: string) => Promise<boolean>;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: Notify;
}) {
  const isExerciseLesson = lesson.type === "exercise";
  const saved = lesson.instructions ?? "";
  const [instructions, setInstructions] = useState(saved);
  const hasExercise = isExerciseLesson || saved.trim() !== "";
  const changed = instructions.trim() !== saved.trim();

  async function saveExercise() {
    const removing = !isExerciseLesson && !instructions.trim();
    if (removing && lesson.exercise_files.length && !(await lmsConfirm({ title: "Remove this exercise?", text: "Its files are removed too.", confirm: "Remove", danger: true }))) return;
    void run(
      `/api/lms/teach/lessons/${lesson.id}/exercise`,
      "PUT",
      { instructions },
      removing ? "Exercise removed." : isExerciseLesson ? "Instructions saved." : "Exercise saved."
    );
  }

  if (!editable && !hasExercise) return null;
  return (
    <div className="ops-lms-subcard">
      <h4>{isExerciseLesson ? "Exercise" : "Exercise for this lesson (optional)"}</h4>
      <label className="ops-lms-field">
        <span>What should students do?</span>
        <textarea
          className="ops-lms-input ops-lms-textarea"
          rows={5}
          maxLength={20000}
          value={instructions}
          disabled={!editable}
          onChange={(event) => setInstructions(event.target.value)}
        />
        {editable && !isExerciseLesson ? <small className="ops-lms-hint">Leave it empty for no exercise.</small> : null}
      </label>
      {editable ? (
        <div style={{ marginTop: 10 }}>
          <button type="button" className="ops-lms-btn" disabled={busy || !changed} onClick={() => void saveExercise()}>
            {changed ? (isExerciseLesson ? "Save instructions" : "Save exercise") : "Saved"}
          </button>
        </div>
      ) : null}
      <h4 style={{ marginTop: 16 }}>Exercise files</h4>
      {hasExercise ? (
        <>
          <LmsFileList files={lesson.exercise_files} editable={editable} onCourse={onCourse} onMessage={onMessage} emptyText="No exercise files yet." />
          {editable ? (
            <LmsUploadButton
              courseId={courseId}
              purpose="file"
              label="Attach a brief or worksheet"
              confirm={confirmFile(courseId, { lesson_id: lesson.id, for_exercise: true })}
              onCourse={onCourse}
              onMessage={onMessage}
            />
          ) : null}
        </>
      ) : (
        <p className="ops-lms-muted" style={{ margin: 0 }}>
          Save the exercise first, then attach a file.
        </p>
      )}
    </div>
  );
}
