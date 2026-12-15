import type { Metadata } from "next";
import { QuickCallBookedSignal } from "@/features/quick-call/quick-call-booked-signal";

export const metadata: Metadata = { title: "Call booked", robots: { index: false, follow: false } };

/**
 * Zoho Bookings sends the visitor here after a booking (its "redirect URL"), inside the Quick Call popup's frame.
 * The page tells the popup at once; the popup then shows "You're booked!" with the time from the booking.
 */
export default function QuickCallBookedPage() {
  return (
    <main style={{ fontFamily: "Roboto, system-ui, sans-serif", fontSize: 16, color: "#150035", textAlign: "center", padding: "48px 16px" }}>
      <p style={{ margin: 0 }}>Your call is booked. One moment…</p>
      <QuickCallBookedSignal />
    </main>
  );
}
