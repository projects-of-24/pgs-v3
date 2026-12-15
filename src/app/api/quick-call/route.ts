import { startQuickCall } from "@/lib/quick-call-server";

export const dynamic = "force-dynamic";

/** POST /api/quick-call { name, email, phone, sourcePage, website } → 201 { ref, bookingUrl }. Logged-in students send only sourcePage. */
export async function POST(request: Request) {
  return startQuickCall(request);
}
