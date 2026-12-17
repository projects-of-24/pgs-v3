import { NextResponse } from "next/server";

/**
 * Retired (17 Dec 2026): a password is no longer changed without the emailed code. My profile → Change password
 * (src/features/login/change-password-dialog.tsx) uses POST /api/auth/code/start { mode: "change" }, then
 * /api/auth/code/verify with the code and the new password (src/lib/login-code-server.ts).
 */
export async function POST() {
  return NextResponse.json(
    { message: "Changing your password now sends a code to your email. Please reload the page and try again from My profile." },
    { status: 410, headers: { "cache-control": "private, no-store" } }
  );
}
