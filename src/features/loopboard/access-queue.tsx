"use client";

import { useId, useState } from "react";
import type { QueueRow } from "./access-server";

const API = "/api/staff/loopboard/access";

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";

function RequestRow({ row, onDecide }: { row: QueueRow; onDecide: (payload: Record<string, unknown>) => Promise<boolean> }) {
  const [level, setLevel] = useState(row.level);
  const [days, setDays] = useState(String(row.days));
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <li className="lb-acc__item">
      <p className="lb-acc__line">
        <strong>{row.requestedBy}</strong> asks for <strong>{row.person}</strong> to help on{" "}
        <a href={`/workspace/loopboard?student=${row.studentId}`}>{row.studentName}</a>&rsquo;s board
      </p>
      <p className="lb-acc__meta">
        {row.level === "edit" ? "Edit" : "View"} · {row.days} {row.days === 1 ? "day" : "days"} · asked {day(row.requestedAt)}
      </p>
      <blockquote className="lb-acc__reason">{row.reason}</blockquote>
      <div className="lb-acc__controls">
        <label htmlFor={`${id}-l`}>Access</label>
        <select id={`${id}-l`} value={level} onChange={(e) => setLevel(e.target.value as QueueRow["level"])}>
          {row.level === "edit" ? <option value="edit">Edit</option> : null}
          <option value="view">View only</option>
        </select>
        <label htmlFor={`${id}-d`}>Days</label>
        <input id={`${id}-d`} type="number" inputMode="numeric" min={1} max={row.days} value={days} onChange={(e) => setDays(e.target.value)} />
        <button
          type="button"
          className="lb-btn lb-btn--primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onDecide({ action: "approve", grantId: row.grantId, level, days: Number(days) });
            setBusy(false);
          }}
        >
          Approve<span className="lb-sr"> {row.person} for {row.studentName}</span>
        </button>
        <button
          type="button"
          className="lb-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onDecide({ action: "decline", grantId: row.grantId });
            setBusy(false);
          }}
        >
          Decline<span className="lb-sr"> {row.person} for {row.studentName}</span>
        </button>
      </div>
      <p className="lb-acc__hint">You can lower the access or the days, not raise them.</p>
    </li>
  );
}

export function AccessQueue({ initial }: { initial: QueueRow[] }) {
  const [rows, setRows] = useState(initial);
  const [message, setMessage] = useState("");
  const requests = rows.filter((r) => r.status === "requested");
  const active = rows.filter((r) => r.status === "active");

  const send = async (payload: Record<string, unknown>): Promise<boolean> => {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; rows?: QueueRow[]; note?: string; message?: string };
    if (data.rows) setRows(data.rows);
    setMessage(data.ok ? (data.note ?? "Saved.") : (data.message ?? "Unable to save."));
    return Boolean(data.ok);
  };

  return (
    <div className="lb-tpl__body">
      <p className="lb-tpl__status" role="status" aria-live="polite">{message}</p>

      <section className="lb-tpl__card" aria-labelledby="lb-acc-req">
        <h2 id="lb-acc-req" className="lb-tpl__h2">Waiting for you <span className="lb-tpl__count">{requests.length}</span></h2>
        {requests.length ? (
          <ul className="lb-acc__list">
            {requests.map((row) => (
              <RequestRow key={row.grantId} row={row} onDecide={send} />
            ))}
          </ul>
        ) : (
          <p className="lb-acc__empty">No requests waiting.</p>
        )}
      </section>

      <section className="lb-tpl__card" aria-labelledby="lb-acc-live">
        <h2 id="lb-acc-live" className="lb-tpl__h2">Access in use <span className="lb-tpl__count">{active.length}</span></h2>
        {active.length ? (
          <div className="lb-ov__scroll" role="region" aria-label="Fellow access in use" tabIndex={0}>
            <table className="lb-ov__table">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Helper</th>
                  <th scope="col">Access</th>
                  <th scope="col">Until</th>
                  <th scope="col">Asked by</th>
                  <th scope="col"><span className="lb-sr">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {active.map((row) => (
                  <tr key={row.grantId}>
                    <th scope="row"><a className="lb-ov__name" href={`/workspace/loopboard?student=${row.studentId}`}>{row.studentName}</a></th>
                    <td>{row.person}</td>
                    <td>{row.level === "edit" ? "Edit" : "View"}</td>
                    <td>{day(row.expiresAt)}</td>
                    <td>{row.requestedBy}</td>
                    <td>
                      <button type="button" className="lb-btn" onClick={() => void send({ action: "revoke", grantId: row.grantId })}>
                        Revoke<span className="lb-sr"> {row.person} on {row.studentName}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="lb-acc__empty">Nobody has fellow access right now.</p>
        )}
      </section>
    </div>
  );
}
