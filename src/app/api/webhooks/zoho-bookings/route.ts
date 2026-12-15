import { NextResponse } from "next/server";
import { receiveBookingWebhook } from "@/lib/quick-call-server";
import { logServerError } from "@/lib/server-security";

export const dynamic = "force-dynamic";
/** Zoho CRM + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

/**
 * POST /api/webhooks/zoho-bookings: the Zoho Bookings workflow (Booked, Rescheduled, Cancelled) posts the
 * booking here with the x-pgs-webhook-secret header. Saving the same booking twice changes nothing.
 */
export async function POST(request: Request) {
  try {
    const { status, body } = await receiveBookingWebhook(request);
    return NextResponse.json(body, { status });
  } catch (error) {
    logServerError("quick_call_webhook_failed", error);
    // Zoho may retry; the booking id keeps a retry from saving twice.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
