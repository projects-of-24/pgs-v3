import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { syncBookingsFromZoho } from "@/lib/quick-call-server";
import { logServerError } from "@/lib/server-security";
import { getStaffContext } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";
/** Each booking is read in full from Zoho, five at a time. */
export const maxDuration = 60;

/** POST /api/admin/booking-calls/sync (Super Admin) → { seen, created, updated, failed }. Sends no email. */
export async function POST() {
  const context = await getStaffContext();
  if (!context?.roles.includes("super_admin")) return jsonError("Not found.", 404);
  try {
    const result = await syncBookingsFromZoho();
    if (!result) return jsonError("Zoho Bookings is not connected on this server (ZOHO_BOOKINGS_REFRESH_TOKEN).", 503);
    return NextResponse.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    logServerError("booking_calls_sync_failed", error);
    return jsonError("Zoho Bookings could not be reached. Please try again.", 502);
  }
}
