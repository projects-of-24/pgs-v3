"use client";

/**
 * My courses, as OAS Teach → Courses: the creator's courses as cards, newest first, 20 a page,
 * with a title search; each card opens, previews or duplicates the course. New course is a
 * pop-up asking only for the title; the draft opens straight after.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { courseStateLabel, courseStateTone, type LmsCourseCard } from "@/features/lms/lms-course-types";
import { teachApi } from "@/features/lms/lms-teach-client";

const PAGE = 20;
const rupees = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
const priceOf = (course: LmsCourseCard) => (course.is_free ? "Free" : rupees(course.price));

export function LmsMyCourses({ courses, creationLocked = false }: { courses: LmsCourseCard[]; creationLocked?: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchId = useId();

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? courses.filter((course) => course.title.toLowerCase().includes(q)) : courses;
  }, [courses, query]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const current = Math.min(page, pages - 1);
  const rows = shown.slice(current * PAGE, current * PAGE + PAGE);

  async function duplicate(course: LmsCourseCard) {
    setBusy(course.id);
    setNotice(null);
    setError(null);
    const result = await teachApi(`/api/lms/teach/courses/${course.id}/duplicate`, "POST", {});
    setBusy(null);
    if (!result.ok) return setError(result.message);
    setNotice(`${String(result.data.title ?? `Copy of ${course.title}`)} is a new draft.`);
    setQuery("");
    setPage(0);
    router.refresh();
  }

  return (
    <div className="ops-lms ops-lms-courses">
      <div className="ops-lms-courses-head">
        {creationLocked ? (
          <p className="ops-lms-note" role="note">
            Course creation is locked for you, so New course and Duplicate are off. You can still edit your courses. Contact the LMS team.
          </p>
        ) : (
          <>
            <p className="ops-lms-hint">A new course starts as a private draft only you (and the LMS team) can see.</p>
            <button type="button" className="ops-lms-btn" onClick={() => setCreating(true)}>
              New course
            </button>
          </>
        )}
      </div>

      {error ? (
        <p className="ops-lms-status ops-lms-status--error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ops-lms-status ops-lms-status--ok" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ops-lms-field ops-lms-courses-search">
        <label htmlFor={searchId}>Search your courses</label>
        <input
          id={searchId}
          className="ops-lms-input"
          type="search"
          maxLength={100}
          placeholder="Course title"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(0);
          }}
        />
      </div>

      {rows.length === 0 ? (
        <p className="ops-lms-empty">{query.trim() ? "No course matches that search." : "No courses yet. Press New course to start your first draft."}</p>
      ) : (
        <section aria-label="Your courses">
          <ul className="ops-lms-course-cards">
            {rows.map((course) => (
              <li key={course.id} className="ops-lms-course-card">
                <div className="ops-lms-course-thumb" aria-hidden="true">
                  {course.thumbnail_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable
                    <img src={course.thumbnail_url} alt="" />
                  ) : (
                    "No thumbnail yet"
                  )}
                </div>
                <div className="ops-lms-course-top">
                  <h2>{course.title}</h2>
                  <span className={`ops-lms-chip ops-lms-chip--status-${courseStateTone(course)}`}>{courseStateLabel(course)}</span>
                </div>
                <p className="ops-lms-course-meta">
                  {course.category ?? "No category yet"} · {course.level ?? "No level yet"} · {course.lessons} {course.lessons === 1 ? "lesson" : "lessons"} ·{" "}
                  {priceOf(course)}
                </p>
                <p className="ops-lms-course-meta">
                  {course.students} {course.students === 1 ? "student" : "students"} · {rupees(course.sales)} sales
                </p>
                <div className="ops-lms-course-actions">
                  <Link className="ops-lms-btn" href={`/ops/lms/teach/courses/${course.id}`} aria-label={`Open ${course.title}`}>
                    Open
                  </Link>
                  <Link className="ops-lms-btn ops-lms-btn--ghost" href={`/ops/lms/teach/courses/${course.id}/preview`} aria-label={`Preview ${course.title}`}>
                    Preview
                  </Link>
                  {creationLocked ? null : (
                    <button
                      type="button"
                      className="ops-lms-btn ops-lms-btn--ghost"
                      aria-label={`Duplicate ${course.title}`}
                      disabled={busy !== null}
                      onClick={() => void duplicate(course)}
                    >
                      {busy === course.id ? "Duplicating…" : "Duplicate"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav className="ops-lms-pager" aria-label="Pages">
        <span>{shown.length ? `Showing ${current * PAGE + 1}–${current * PAGE + rows.length} of ${shown.length}` : "Showing 0 of 0"}</span>
        <span className="ops-lms-actions">
          <span>
            Page {current + 1} of {pages}
          </span>
          <button type="button" className="ops-lms-icon-btn" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}>
            ‹
          </button>
          <button type="button" className="ops-lms-icon-btn" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            ›
          </button>
        </span>
      </nav>

      {creating ? <NewCourseDialog onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

/** "New course": the title, then a private draft with the template's default sections. It opens. */
function NewCourseDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const fieldId = useId();
  const hintId = useId();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = dialog.current;
    if (el && !el.open) el.showModal?.();
    field.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await teachApi("/api/lms/teach/courses", "POST", { title: title.trim() });
    if (!result.ok || !result.course) {
      setBusy(false);
      return setError(result.message || "Unable to create the course.");
    }
    router.push(`/ops/lms/teach/courses/${result.course.id}`);
  }

  return (
    <dialog
      ref={dialog}
      className="ops-lms-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form className="ops-lms-dialog-card" onSubmit={create} noValidate>
        <h2 id={titleId}>New course</h2>
        <label htmlFor={fieldId} className="ops-lms-dialog-label">
          Course title
        </label>
        <input
          id={fieldId}
          ref={field}
          className="ops-lms-input"
          maxLength={120}
          placeholder="e.g. IELTS in 30 days"
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <p id={hintId} className="ops-lms-hint">
          Starts as a private draft only you (and the LMS team) can see.
        </p>
        {error ? (
          <p className="ops-lms-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="ops-lms-dialog-actions">
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ops-lms-btn" disabled={busy || title.trim().length < 3}>
            {busy ? "Creating…" : "Create draft"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
