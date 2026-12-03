"use client";

import { useState } from "react";

type Week = { week: string; enrolments: number; completions: number; signups?: number; tickets?: number | null };
const METRICS = [
  { key: "enrolments", label: "Enrolments", one: "enrolment" },
  { key: "completions", label: "Completions", one: "completion" },
  { key: "signups", label: "Sign-ups", one: "sign-up" },
  { key: "tickets", label: "Tickets", one: "ticket" }
] as const;
type Metric = (typeof METRICS)[number]["key"];

const W = 600;
const H = 200;
const BASE = 170;
const PLOT = 150;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-30" → "30 Nov", the same on the server and in the browser. */
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""}`;
const count = (n: number, metric: Metric) => `${n} ${METRICS.find((m) => m.key === metric)?.one ?? ""}${n === 1 ? "" : "s"}`;
const valueOf = (week: Week, metric: Metric) => Number(week[metric] ?? 0);

/** Last 12 weeks, one series at a time (one hue), hover/focus tooltip, table for screen readers. */
export function LmsWeeklyChart({ weekly }: { weekly: Week[] }) {
  // Sign-ups and Tickets show only when the data carries them (Tickets: with the Support desk menu).
  const metrics = METRICS.filter((item) => weekly.some((week) => week[item.key] !== undefined && week[item.key] !== null));
  const [metric, setMetric] = useState<Metric>("enrolments");
  const [hover, setHover] = useState<number | null>(null);
  const name = METRICS.find((item) => item.key === metric)?.label ?? "";
  const top = Math.max(1, ...weekly.map((week) => valueOf(week, metric)));
  const slot = W / Math.max(1, weekly.length);
  const barW = Math.min(30, slot - 12);
  const total = weekly.reduce((sum, week) => sum + valueOf(week, metric), 0);
  const active = hover === null ? null : weekly[hover];

  return (
    <div className="ops-lms-chart">
      <div className="ops-lms-chart-head">
        <h3>Last 12 weeks · {name.toLowerCase()}</h3>
        <div className="ops-lms-segmented" role="group" aria-label="Show">
          {metrics.map((item) => (
            <button key={item.key} type="button" aria-pressed={metric === item.key} onClick={() => setMetric(item.key)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="ops-lms-chart-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name} per week, last 12 weeks: ${total} in all`} onMouseLeave={() => setHover(null)}>
          {[0, 0.5, 1].map((step) => (
            <line key={step} x1="0" x2={W} y1={BASE - step * PLOT} y2={BASE - step * PLOT} className="ops-lms-chart-grid" />
          ))}
          <text x="0" y={BASE - PLOT - 6} className="ops-lms-chart-axis">
            {top}
          </text>
          {weekly.map((week, index) => {
            const value = valueOf(week, metric);
            const h = value ? Math.max(3, (value / top) * PLOT) : 0;
            const x = index * slot + (slot - barW) / 2;
            return (
              <g key={week.week}>
                {/* hit target: the whole column */}
                <rect
                  x={index * slot}
                  y={BASE - PLOT}
                  width={slot}
                  height={PLOT + 24}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`Week of ${shortDate(week.week)}: ${count(value, metric)}`}
                  onMouseEnter={() => setHover(index)}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover(null)}
                />
                {h ? (
                  <path
                    d={`M${x},${BASE} v${-(h - 4)} q0,-4 4,-4 h${barW - 8} q4,0 4,4 v${h - 4} z`}
                    className={`ops-lms-chart-bar${hover === index ? " is-hover" : ""}`}
                    pointerEvents="none"
                  />
                ) : null}
                <text x={x + barW / 2} y={BASE + 18} textAnchor="middle" className="ops-lms-chart-axis" pointerEvents="none">
                  {index % 2 === weekly.length % 2 ? shortDate(week.week) : ""}
                </text>
              </g>
            );
          })}
          <line x1="0" x2={W} y1={BASE} y2={BASE} className="ops-lms-chart-base" />
        </svg>
        {active && hover !== null ? (
          <div className="ops-lms-chart-tip" style={{ left: `${((hover + 0.5) / weekly.length) * 100}%` }} role="status">
            <small>Week of {shortDate(active.week)}</small>
            <strong>
              {count(valueOf(active, metric), metric)}
            </strong>
          </div>
        ) : null}
      </div>
      <table className="ops:sr-only">
        <caption>{name} per week</caption>
        <thead>
          <tr>
            <th scope="col">Week of</th>
            <th scope="col">{name}</th>
          </tr>
        </thead>
        <tbody>
          {weekly.map((week) => (
            <tr key={week.week}>
              <td>{shortDate(week.week)}</td>
              <td>{valueOf(week, metric)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal bars of one measure (one hue), value labels at the end. */
export function LmsBarList({ rows, label, empty }: { rows: { name: string; value: number; note?: string }[]; label: string; empty: string }) {
  if (!rows.length) return <p className="ops-lms-empty">{empty}</p>;
  const top = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="ops-lms-barlist" aria-label={label}>
      {rows.map((row) => (
        <li key={row.name}>
          <span className="ops-lms-barlist-row">
            <span>{row.name}</span>
            <strong>
              {row.value}
              {row.note ? <small> · {row.note}</small> : null}
            </strong>
          </span>
          <span className="ops-lms-barlist-track" aria-hidden="true">
            <span style={{ width: `${row.value ? Math.max(2, (row.value / top) * 100) : 0}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
