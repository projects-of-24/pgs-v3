import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runWebinarHandoff } from "@/features/lms/lms-webinar-handoff";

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
 * GET /api/cron/lms-webinar-handoff — Authorization: Bearer CRON_SECRET
 * Runs due PGS → Zoho Meeting jobs: retries, anything after() missed, and the 24h / 1h / 5 min reminders.
 * Schedule it every minute, so the 5-minute reminder is on time.
 */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const result = await runWebinarHandoff({ limit: 50 });
  return NextResponse.json({ ok: true, ...result });
}
