import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { quickCallStatus } from "@/lib/quick-call-server";
import { logServerError } from "@/lib/server-security";

export const dynamic = "force-dynamic";

/** GET /api/quick-call/status?ref=<call_leads.id> → { booked, status, startTime, endTime, timezone }. The popup asks every 2 seconds. */
export async function GET(request: Request) {
  try {
    const status = await quickCallStatus(new URL(request.url).searchParams.get("ref"));
    if (!status) return jsonError("Unknown request.", 400);
    return NextResponse.json(status, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    logServerError("quick_call_status_failed", error);
    return jsonError("Please try again.", 503);
  }
}
