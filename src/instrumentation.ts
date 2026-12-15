/**
 * Runs once when the Next.js server starts.
 *
 * Quick Call, local only: Zoho Bookings cannot call the webhook on localhost, so with ZOHO_BOOKINGS_POLL_SECONDS
 * set (and CRON_SECRET) the dev server asks its own /api/cron/zoho-bookings route on a timer. That route picks up
 * new, moved and cancelled bookings from Zoho and sends the same emails the webhook would.
 * Not used on Vercel (no long-running server there): Vercel Cron calls the same route every 15 minutes
 * (vercel.json), as a back-up to the Zoho workflows (webhook).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL) return;
  const seconds = Number(process.env.ZOHO_BOOKINGS_POLL_SECONDS ?? 0);
  const secret = process.env.CRON_SECRET?.trim();
  if (!Number.isFinite(seconds) || seconds <= 0 || !secret) return;

  // The dev server reloads this file on changes: one timer only.
  const state = globalThis as typeof globalThis & { __pgsZohoBookingsPoll?: ReturnType<typeof setInterval> };
  if (state.__pgsZohoBookingsPoll) clearInterval(state.__pgsZohoBookingsPoll);

  const url = `http://127.0.0.1:${process.env.PORT || "7000"}/api/cron/zoho-bookings`;
  let running = false;
  const poll = async () => {
    if (running) return;
    running = true;
    try {
      const response = await fetch(url, { headers: { authorization: `Bearer ${secret}` }, cache: "no-store", signal: AbortSignal.timeout(55_000) });
      const result = (await response.json().catch(() => ({}))) as { created?: number; updated?: number; failed?: number };
      if (!response.ok) console.warn(`[quick-call] Zoho Bookings poll failed: HTTP ${response.status}`);
      else if (result.created || result.updated || result.failed) {
        console.info(`[quick-call] Zoho Bookings poll: ${result.created ?? 0} new, ${result.updated ?? 0} changed, ${result.failed ?? 0} failed`);
      }
    } catch (error) {
      console.warn(`[quick-call] Zoho Bookings poll failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      running = false;
    }
  };
  state.__pgsZohoBookingsPoll = setInterval(poll, Math.max(30, seconds) * 1000);
  console.info(`[quick-call] Polling Zoho Bookings every ${Math.max(30, seconds)}s (local).`);
}
