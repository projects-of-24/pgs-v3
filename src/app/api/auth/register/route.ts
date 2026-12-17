import { NextResponse } from "next/server";

/**
 * Retired (17 Dec 2026): sign up confirms the email with a code. POST /api/auth/code/start with mode "signup",
 * then /api/auth/code/verify (src/lib/login-code-server.ts).
 */
export async function POST() {
  return NextResponse.json(
    { message: "Sign up now sends a code to your email. Please reload the page and sign up again." },
    { status: 410, headers: { "cache-control": "private, no-store" } }
  );
}
