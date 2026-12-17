/**
 * Remember me (sign-in screens, OAS canvas 17 Dec 2026).
 *
 * Unticked: the Supabase session cookies are written without Max-Age/Expires, so the browser drops them when it
 * closes. A session-only, httpOnly marker cookie tells every later refresh (src/proxy.ts and
 * src/lib/supabase/server.ts) to keep writing them that way. Ticked: the marker is removed and Supabase's own
 * expiry applies.
 */
export const SESSION_ONLY_COOKIE = "pgs_session_only";

type CookieOptions = { maxAge?: number; expires?: Date | number | string; [key: string]: unknown };

/** The options to write one auth cookie with. A deletion (empty value) keeps its options so it still deletes. */
export function authCookieOptions<T extends CookieOptions | undefined>(name: string, value: string, options: T, sessionOnly: boolean): T {
  if (!sessionOnly || !value || !options || !name.startsWith("sb-")) return options;
  const { maxAge, expires, ...rest } = options;
  void maxAge;
  void expires;
  return rest as T;
}
