"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { LmsAccessRow, LmsPublishedCourse, LmsStudentHit } from "@/features/lms/lms-admin-data";
import { LmsRemoveAccessButton } from "@/features/lms/lms-admin-widgets";
import { LmsPager } from "@/features/lms/lms-my-students";
import { teachApi } from "@/features/lms/lms-teach-client";

/** How the student got the course (as OAS Course access). */
const HOW: Record<LmsAccessRow["source"], [string, string]> = {
  purchase: ["Bought", "ops-lms-chip"],
  free: ["Free course", "ops-lms-chip"],
  given: ["Given", "ops-lms-chip ops-lms-chip--info"]
};

const dateOf = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function ago(value: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const units: [number, string][] = [
    [60, "minute"],
    [3600, "hour"],
    [86400, "day"],
    [86400 * 30, "month"],
    [86400 * 365, "year"]
  ];
  let picked = units[0];
  for (const unit of units) if (seconds >= unit[0]) picked = unit;
  const n = Math.floor(seconds / picked[0]);
  return `${n} ${picked[1]}${n === 1 ? "" : "s"} ago`;
}

function accessOf(row: LmsAccessRow): string {
  if (!row.access_ends_at) return "Lifetime";
  return `${row.expired ? "Ended" : "Until"} ${dateOf(row.access_ends_at)}`;
}

/** A search box whose matches open as soon as it is focused; a match picked shows in its place with Change. */
function Picker<T>({
  label,
  placeholder,
  value,
  onPick,
  search,
  keyOf,
  chosen,
  option,
  group
}: {
  label: string;
  placeholder: string;
  value: T | null;
  onPick: (value: T | null) => void;
  search: (q: string) => Promise<T[]>;
  keyOf: (item: T) => string;
  chosen: (item: T) => ReactNode;
  option: (item: T) => ReactNode;
  group?: (item: T) => string;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<T[] | null>(null);
  const asked = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const searchRef = useRef(search);

  useEffect(() => {
    searchRef.current = search;
  }, [search]);

  useEffect(() => {
    if (!open) return undefined;
    const ask = ++asked.current;
    const timer = setTimeout(async () => {
      const found = await searchRef.current(q.trim());
      if (ask === asked.current) setMatches(found);
    }, 250);
    return () => clearTimeout(timer);
  }, [q, open]);

  // A click outside closes the matches.
  useEffect(() => {
    if (!open) return undefined;
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  if (value) {
    return (
      <div className="ops-lms-field">
        <span id={`${id}-label`} className="ops-lms-ca-label">
          {label}
        </span>
        <div className="ops-lms-ca-chosen" role="group" aria-labelledby={`${id}-label`}>
          <span>{chosen(value)}</span>
          <button
            type="button"
            className="ops-lms-icon-btn"
            aria-label={`Change ${label.toLowerCase()}`}
            onClick={() => {
              onPick(null);
              setQ("");
              setOpen(true);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            Change
          </button>
        </div>
      </div>
    );
  }

  let lastGroup: string | null = null;
  return (
    <div className="ops-lms-field ops-lms-ca-pick" ref={box}>
      <label htmlFor={id} className="ops-lms-ca-label">
        {label}
      </label>
      <input
        ref={input}
        id={id}
        type="text"
        className="ops-lms-input"
        role="combobox"
        autoComplete="off"
        maxLength={100}
        placeholder={placeholder}
        value={q}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-matches`}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQ(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      />
      {open ? (
        <div className="ops-lms-ca-matches" id={`${id}-matches`} role="group" aria-label={`${label} matches`}>
          {matches === null ? <p className="ops-lms-ca-none">Loading…</p> : null}
          {matches?.length === 0 ? <p className="ops-lms-ca-none">Nothing matches.</p> : null}
          {matches?.map((item) => {
            const heading = group?.(item) ?? null;
            const showHeading = heading !== null && heading !== lastGroup;
            lastGroup = heading;
            return (
              <div key={keyOf(item)}>
                {showHeading ? <p className="ops-lms-ca-group">{heading}</p> : null}
                <button
                  type="button"
                  className="ops-lms-ca-match"
                  onClick={() => {
                    onPick(item);
                    setQ("");
                    setOpen(false);
                  }}
                >
                  {option(item)}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** The Give access card: pick a student and a course, give a reason. */
function GiveAccess({ courses, onDone }: { courses: LmsPublishedCourse[]; onDone: (notice: { kind: "ok" | "error"; text: string }) => void }) {
  const router = useRouter();
  const reasonId = useId();
  const [student, setStudent] = useState<LmsStudentHit | null>(null);
  const [course, setCourse] = useState<LmsPublishedCourse | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = Boolean(student && course && reason.trim().length >= 3 && !busy);

  async function give(event: FormEvent) {
    event.preventDefault();
    if (!ready || !student || !course) return;
    setBusy(true);
    const result = await teachApi("/api/lms/admin/access", "POST", { student_id: student.student_id, course_id: course.course_id, reason });
    setBusy(false);
    if (!result.ok) return onDone({ kind: "error", text: result.message });
    onDone({ kind: "ok", text: `${student.full_name || "The student"} now has ${course.title}.` });
    setStudent(null);
    setCourse(null);
    setReason("");
    router.refresh();
  }

  const sorted = [...courses].sort((a, b) => a.creator_name.localeCompare(b.creator_name) || a.title.localeCompare(b.title));

  return (
    <form className="ops-lms-card ops-lms-ca-give" onSubmit={give} aria-labelledby="ops-lms-ca-give-title" noValidate>
      <h2 id="ops-lms-ca-give-title">Give access</h2>
      <div className="ops-lms-ca-pickers">
        <Picker<LmsStudentHit>
          label="Student"
          placeholder="Search by name, PGS code or email"
          value={student}
          onPick={setStudent}
          keyOf={(s) => s.student_id}
          search={async (q) => {
            const result = await teachApi(`/api/lms/admin/students?q=${encodeURIComponent(q)}`, "GET");
            return result.ok && Array.isArray(result.data.students) ? (result.data.students as LmsStudentHit[]) : [];
          }}
          chosen={(s) => (
            <>
              <b>{s.full_name || s.email || "No name"}</b>
              {s.pgs_code ? ` · ${s.pgs_code}` : ""}
              {s.email ? ` · ${s.email}` : ""}
            </>
          )}
          option={(s) => (
            <>
              <b>{s.full_name || s.email || "No name"}</b>
              {s.pgs_code ? ` · ${s.pgs_code}` : ""}
              {s.email ? ` · ${s.email}` : ""}
            </>
          )}
        />
        <Picker<LmsPublishedCourse>
          label="Course"
          placeholder="Search by course or teacher"
          value={course}
          onPick={setCourse}
          keyOf={(c) => c.course_id}
          search={async (q) => {
            const needle = q.toLowerCase();
            return needle ? sorted.filter((c) => c.title.toLowerCase().includes(needle) || c.creator_name.toLowerCase().includes(needle)) : sorted;
          }}
          group={(c) => c.creator_name}
          chosen={(c) => (
            <>
              <b>{c.title}</b> · {c.creator_name}
            </>
          )}
          option={(c) => <b>{c.title}</b>}
        />
      </div>
      <div className="ops-lms-field">
        <label htmlFor={reasonId} className="ops-lms-ca-label">
          Reason
        </label>
        <input
          id={reasonId}
          className="ops-lms-input"
          maxLength={500}
          placeholder="e.g. Paid twice at the bank; support ticket"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      <div className="ops-lms-ca-actions">
        <button type="submit" className="ops-lms-btn" disabled={!ready}>
          {busy ? "Giving…" : "Give access"}
        </button>
      </div>
    </form>
  );
}

/** Course access (as OAS): give access for support cases, and see who has which course and how. */
export function LmsCourseAccess({
  courses,
  rows,
  total,
  page,
  q
}: {
  courses: LmsPublishedCourse[];
  rows: LmsAccessRow[];
  total: number;
  page: number;
  q: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState(q);

  const hrefWith = (next: Record<string, string | null>) => {
    const copy = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value) copy.set(key, value);
      else copy.delete(key);
    }
    const text = copy.toString();
    return text ? `${pathname}?${text}` : pathname;
  };

  useEffect(() => {
    if (search.trim() === q) return undefined;
    const timer = setTimeout(() => router.replace(hrefWith({ q: search.trim() || null, page: null }), { scroll: false }), 300);
    return () => clearTimeout(timer);
    // hrefWith reads the current URL; re-running on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, q]);

  return (
    <div className="ops-lms ops-lms-ca">
      {notice ? (
        <p className={`ops-lms-status ops-lms-status--${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      ) : null}

      <GiveAccess courses={courses} onDone={setNotice} />

      <div role="region" aria-label="Course access list" className="ops-lms-card">
        <div className="ops-lms-ca-head">
          <h2>Who has which course</h2>
          <label className="ops-lms-field ops-lms-ca-search">
            <span className="ops:sr-only">Search access</span>
            <input
              type="search"
              className="ops-lms-input"
              value={search}
              maxLength={100}
              placeholder="Search student, PGS code, email or course"
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="ops-lms-empty">{q ? "Nothing matches." : "Nobody has a course yet."}</p>
        ) : (
          <div className="ops-lms-table-wrap">
            <table className="ops-lms-table ops-lms-ca-table" aria-label="Course access">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Course</th>
                  <th scope="col">How</th>
                  <th scope="col">Progress</th>
                  <th scope="col">Since</th>
                  <th scope="col">Access</th>
                  <th scope="col">
                    <span className="ops:sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="ops-lms-ca-who">
                      <strong>{row.student_name || "No name"}</strong>
                      <small className="ops-lms-ca-facts">{[row.pgs_code, row.student_email].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td>
                      {row.course_title}
                      <small className="ops-lms-ca-facts">{row.teacher_name}</small>
                    </td>
                    <td>
                      <span className={HOW[row.source][1]}>{row.source === "given" && row.given_by_name ? `Given by ${row.given_by_name}` : HOW[row.source][0]}</span>
                      {row.reason ? <small className="ops-lms-ca-facts">{row.reason}</small> : null}
                    </td>
                    <td>
                      <span className="ops-lms-progress-track" aria-hidden="true">
                        <span style={{ width: `${row.percent}%` }} />
                      </span>
                      <small className="ops-lms-ca-facts">
                        {row.percent}% · {row.done} of {row.required} lessons{row.started ? "" : " · not started"}
                      </small>
                    </td>
                    <td className="ops-lms-ca-since">{ago(row.created_at)}</td>
                    <td className="ops-lms-ca-since">{accessOf(row)}</td>
                    <td>
                      {row.source === "given" ? (
                        <LmsRemoveAccessButton enrolmentId={row.id} label={`${row.student_name || "this student"}'s access to ${row.course_title}`} />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <LmsPager total={total} page={page} href={(n) => hrefWith({ page: n > 1 ? String(n) : null })} label="Course access pages" />
      </div>
    </div>
  );
}
