import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { authCookieOptions, SESSION_ONLY_COOKIE } from "@/lib/login-session";
import { authCookieDomain } from "@/lib/staff-hosts";
import { requireSupabasePublicConfig } from "@/lib/supabase/config";

async function cookieDomainOfRequest() {
  const requestHeaders = await headers();
  const hostname = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  return authCookieDomain(hostname);
}

/**
 * The Supabase client for Server Components and Route Handlers. `sessionOnly` (Remember me unticked) writes the
 * session cookies without an expiry; left out, it follows this browser's Remember me marker.
 */
export async function createSupabaseServerClient(options: { sessionOnly?: boolean } = {}) {
  const { url, key } = requireSupabasePublicConfig();
  const cookieStore = await cookies();
  const cookieDomain = await cookieDomainOfRequest();
  const sessionOnly = options.sessionOnly ?? cookieStore.has(SESSION_ONLY_COOKIE);
  return createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values, responseHeaders) => {
        void responseHeaders; // Private/no-store response headers are enforced in Next config and Proxy.
        try {
          values.forEach(({ name, value, options: cookieOptions }) => {
            const kept = authCookieOptions(name, value, cookieOptions, sessionOnly);
            cookieStore.set(
              name,
              value,
              cookieDomain ? { ...kept, domain: cookieDomain } : kept
            );
          });
        } catch {
          // Server Components cannot set cookies. The proxy refreshes sessions.
        }
      }
    }
  });
}

/** Remember me: sets (unticked) or clears (ticked) the session-only marker in a Route Handler. */
export async function rememberSession(remember: boolean) {
  const cookieStore = await cookies();
  const domain = await cookieDomainOfRequest();
  const base = { path: "/", ...(domain ? { domain } : {}) };
  if (remember) cookieStore.delete({ name: SESSION_ONLY_COOKIE, ...base });
  else cookieStore.set(SESSION_ONLY_COOKIE, "1", { ...base, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
}
