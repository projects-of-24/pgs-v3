import { NextResponse } from "next/server";

/**
 * Retired (17 Dec 2026): a password alone no longer signs anyone in. Every door asks for the emailed code:
 * POST /api/auth/code/start, then /api/auth/code/verify (src/lib/login-code-server.ts).
 */
export async function POST() {
  return NextResponse.json(
    { message: "Sign in now sends a code to your email. Please reload the page and log in again." },
    { status: 410, headers: { "cache-control": "private, no-store" } }
  );
}
