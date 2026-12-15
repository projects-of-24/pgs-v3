"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const BUTTON = { minHeight: 40, padding: "8px 16px", borderRadius: 6, border: "2px solid #4b2d8a", background: "#fff", color: "#3a1d73", fontWeight: 700, cursor: "pointer" } as const;

/** Booking Calls → "Sync from Zoho": brings in bookings Zoho's webhook did not send, and the latest times and links. */
export function SyncButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function sync() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/booking-calls/sync", { method: "POST" });
      const result = (await response.json().catch(() => ({}))) as { created?: number; updated?: number; failed?: number; error?: string; message?: string };
      if (!response.ok) {
        setMessage(result.error ?? result.message ?? "Sync failed. Please try again.");
        return;
      }
      setMessage(`${result.created ?? 0} new, ${result.updated ?? 0} updated${result.failed ? `, ${result.failed} could not be read` : ""}.`);
      router.refresh();
    } catch {
      setMessage("Sync failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", justifyItems: "end", gap: 6 }}>
      <button type="button" style={BUTTON} onClick={sync} disabled={busy} aria-describedby="booking-sync-result">
        {busy ? "Syncing…" : "Sync from Zoho"}
      </button>
      <small id="booking-sync-result" role="status" style={{ color: "var(--ops-muted)" }}>{message}</small>
    </div>
  );
}
