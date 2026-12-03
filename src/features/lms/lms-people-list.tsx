"use client";

/**
 * Teachers and Students, as OAS People → Teachers / Students (SupportLocksList): each person's
 * account, support person and three locks, 20 a page with a search. Anyone with the menu may
 * look; only Super Admin changes support or locks (the database checks that too).
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { LmsPeoplePage, LmsPersonKind, LmsPersonRow } from "@/features/lms/lms-admin-data";
import { lmsDate } from "@/features/lms/lms-format";
import { teachApi } from "@/features/lms/lms-teach-client";

const PAGE = 20;

const LOCKS: Record<LmsPersonKind, [string, string][]> = {
  teacher: [
    ["access", "LMS access"],
    ["creation", "Course creation"],
    ["sales", "New sales"]
  ],
  student: [
    ["access", "LMS access"],
    ["posting", "Posting"],
    ["purchases", "Purchases"]
  ]
};

export function lastActive(value: string | null | undefined, now = Date.now()): string {
  if (!value) return "Not yet";
  const days = Math.floor((now - new Date(value).getTime()) / 86_400_000);
  if (days < 1) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  return lmsDate(value);
}

function Account({ person }: { person: LmsPersonRow }) {
  if (person.locks.access) return <span className="ops-lms-chip ops-lms-chip--bad">Locked</span>;
  if (person.status && person.status !== "active") return <span className="ops-lms-chip ops-lms-chip--muted">{person.status[0].toUpperCase() + person.status.slice(1)}</span>;
  return <span className="ops-lms-chip ops-lms-chip--ok">Active</span>;
}

export function LmsPeopleList({ kind, data, query }: { kind: LmsPersonKind; data: LmsPeoplePage; query: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(query);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const searchId = useId();
  const first = useRef(true);
  const noun = kind === "teacher" ? "Teacher" : "Student";
  const plural = `${noun.toLowerCase()}s`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE));
  const from = data.total ? (data.page - 1) * PAGE + 1 : 0;
  const to = Math.min(data.page * PAGE, data.total);
  const supportName = (id: string | null) => data.support.find((s) => s.id === id)?.name ?? "Super Admin";
  const locked = !data.can_edit || busy !== null || refreshing;

  // Search as you type (as OAS), back to page 1.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => {
      const q = text.trim();
      router.replace(q ? `${pathname}?q=${encodeURIComponent(q)}` : pathname);
    }, 300);
    return () => clearTimeout(timer);
  }, [text, pathname, router]);

  const pageHref = (n: number) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (n > 1) params.set("page", String(n));
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  async function change(key: string, body: Record<string, unknown>, person: LmsPersonRow, done: string) {
    setBusy(key);
    setNotice(null);
    setError(null);
    const result = await teachApi(`/api/lms/admin/people/${kind}/${person.id}`, "POST", body);
    setBusy(null);
    if (!result.ok) return setError(result.message);
    setNotice(done);
    startRefresh(() => router.refresh());
  }

  return (
    <div className="ops-lms ops-lms-people">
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
      {!data.can_edit ? <p className="ops-lms-hint">You can see {plural}. Only Super Admin can change support or locks.</p> : null}

      <div className="ops-lms-field ops-lms-people-search">
        <label htmlFor={searchId}>Search {plural}</label>
        <input
          id={searchId}
          className="ops-lms-input"
          type="search"
          maxLength={100}
          placeholder={kind === "teacher" ? "Name or email" : "Name, PGS code or email"}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>

      {data.rows.length === 0 ? (
        <p className="ops-lms-empty">{query ? "Nobody matches." : kind === "teacher" ? "No teachers yet. Tick My courses for a staff member in User Management." : "No students yet."}</p>
      ) : (
        <div className="ops-lms-table-wrap ops-lms-people-box" role="region" aria-label={`${noun}s list`} aria-busy={refreshing}>
          <table className="ops-lms-table ops-lms-people-table" aria-label={`${noun}s`}>
            <thead>
              <tr>
                <th scope="col">{noun}</th>
                <th scope="col">Account</th>
                <th scope="col">Support</th>
                <th scope="col" className="is-num">
                  Courses
                </th>
                {kind === "teacher" ? (
                  <>
                    <th scope="col" className="is-num">
                      Sales
                    </th>
                    <th scope="col">Joined</th>
                  </>
                ) : (
                  <th scope="col">Last active</th>
                )}
                <th scope="col">Locks</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((person) => (
                <tr key={person.id}>
                  <th scope="row">
                    <strong className="ops-lms-people-name">{person.name}</strong>
                    {person.email && person.email !== person.name ? <small className="ops-lms-people-email">{person.email}</small> : null}
                    {person.pgs_code ? <small className="ops-lms-people-email">{person.pgs_code}</small> : null}
                  </th>
                  <td>
                    <Account person={person} />
                  </td>
                  <td>
                    <select
                      className="ops-lms-input ops-lms-people-support"
                      aria-label={`Support person for ${person.name}`}
                      value={person.support_id ?? ""}
                      disabled={locked}
                      onChange={(event) => {
                        const id = event.target.value;
                        void change(`${person.id}:support`, { support_id: id }, person, `${supportName(id || null)} now looks after ${person.name}.`);
                      }}
                    >
                      <option value="">Super Admin</option>
                      {data.support.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="is-num">{person.courses}</td>
                  {kind === "teacher" ? (
                    <>
                      <td className="is-num ops-lms-muted" title="Shown once sales exist">
                        —
                      </td>
                      <td className="ops-lms-muted is-date">{lmsDate(person.joined_at)}</td>
                    </>
                  ) : (
                    <td className="ops-lms-muted">{lastActive(person.last_active)}</td>
                  )}
                  <td>
                    <ul className="ops-lms-locks">
                      {LOCKS[kind].map(([lock, label]) => {
                        const on = Boolean(person.locks[lock]);
                        return (
                          <li key={lock}>
                            <span>
                              {label}
                              <span className={on ? "ops-lms-lock-state is-on" : "ops-lms-lock-state"}>{on ? "Locked" : "Unlocked"}</span>
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={on}
                              aria-label={`${label} lock for ${person.name}`}
                              className="ops-lms-lock-switch"
                              disabled={locked}
                              onClick={() => void change(`${person.id}:${lock}`, { lock, on: !on }, person, `${label} ${on ? "unlocked" : "locked"} for ${person.name}.`)}
                            >
                              <span aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav className="ops-lms-pager" aria-label={`${noun}s pages`}>
        <span className="ops-lms-muted">
          Showing {from}–{to} of {data.total.toLocaleString("en-IN")}
        </span>
        <span className="ops-lms-pager-pages">
          <span className="ops-lms-muted">
            Page {data.page} of {pages}
          </span>
          {data.page > 1 ? (
            <Link className="ops-lms-pager-btn" href={pageHref(data.page - 1)} aria-label="Previous page">
              ‹
            </Link>
          ) : (
            <span className="ops-lms-pager-btn is-off" aria-hidden="true">
              ‹
            </span>
          )}
          {data.page < pages ? (
            <Link className="ops-lms-pager-btn" href={pageHref(data.page + 1)} aria-label="Next page">
              ›
            </Link>
          ) : (
            <span className="ops-lms-pager-btn is-off" aria-hidden="true">
              ›
            </span>
          )}
        </span>
      </nav>
    </div>
  );
}
