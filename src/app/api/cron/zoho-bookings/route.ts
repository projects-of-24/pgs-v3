import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { syncBookingsFromZoho } from "@/lib/quick-call-server";
import { logServerError } from "@/lib/server-security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * GET /api/cron/zoho-bookings (Authorization: Bearer CRON_SECRET): asks Zoho Bookings what changed since the
 * last look (new, moved, cancelled quick calls) and handles it like the webhook would, emails included.
 * Locally src/instrumentation.ts calls it every ZOHO_BOOKINGS_POLL_SECONDS, because Zoho cannot reach localhost.
 * On the live site the Zoho workflows (webhook) do this at once, and Vercel Cron runs this route every 15
 * minutes (vercel.json) to catch anything a webhook missed.
 */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const result = await syncBookingsFromZoho("notify");
    if (!result) return NextResponse.json({ ok: false, error: "Zoho Bookings is not connected." }, { status: 503 });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logServerError("quick_call_poll_failed", error);
    return NextResponse.json({ ok: false }, { status: 502 });
  }
}
