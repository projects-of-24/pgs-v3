import "server-only";

/**
 * Zoho Bookings API (India data centre by default): PGS asks Zoho for Quick Call appointments, so bookings
 * arrive even where Zoho cannot call our webhook (localhost, or a workflow that is not set up).
 * Credentials are server-only: ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET (shared) and ZOHO_BOOKINGS_REFRESH_TOKEN
 * (Self Client, scope zohobookings.data.CREATE).
 */

const REQUEST_TIMEOUT_MS = 10_000;

type Json = Record<string, unknown>;
type TokenCache = { token: string; expiresAt: number };
let tokenCache: TokenCache | null = null;

function config() {
  const clientId = process.env.ZOHO_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOHO_CLIENT_SECRET?.trim();
  const refreshToken = process.env.ZOHO_BOOKINGS_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) return null;
  return {
    clientId,
    clientSecret,
    refreshToken,
    accountsUrl: (process.env.ZOHO_ACCOUNTS_URL?.trim() || "https://accounts.zoho.in").replace(/\/$/, ""),
    apiDomain: (process.env.ZOHO_API_DOMAIN?.trim() || "https://www.zohoapis.in").replace(/\/$/, "")
  };
}

export function isZohoBookingsConfigured(): boolean {
  return config() !== null;
}

async function accessToken(settings: NonNullable<ReturnType<typeof config>>, forceRefresh = false): Promise<string> {
  if (!forceRefresh && tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;
  const response = await fetch(`${settings.accountsUrl}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: settings.clientId, client_secret: settings.clientSecret, refresh_token: settings.refreshToken }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store"
  });
  const result = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !result.access_token) throw new Error(`Zoho Bookings token refresh failed: ${result.error ?? `HTTP ${response.status}`}`);
  tokenCache = { token: result.access_token, expiresAt: Date.now() + (result.expires_in ?? 3600) * 1000 };
  return result.access_token;
}

/** Calls the API; a rejected token is refreshed once. Returns response.returnvalue. */
async function call(path: string, init: { method: "GET" | "POST"; body?: URLSearchParams }): Promise<unknown> {
  const settings = config();
  if (!settings) throw new Error("Zoho Bookings is not configured on this server.");
  for (const forceRefresh of [false, true]) {
    const token = await accessToken(settings, forceRefresh);
    const response = await fetch(`${settings.apiDomain}/bookings/v1/json/${path}`, {
      method: init.method,
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
      body: init.body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store"
    });
    if (response.status === 401 && !forceRefresh) {
      tokenCache = null;
      continue;
    }
    const result = (await response.json().catch(() => ({}))) as { response?: { status?: string; returnvalue?: unknown; errormessage?: string } };
    if (!response.ok || result.response?.status !== "success") {
      throw new Error(`Zoho Bookings ${path} failed: ${result.response?.errormessage ?? `HTTP ${response.status}`}`.slice(0, 300));
    }
    return result.response.returnvalue;
  }
  throw new Error("Zoho Bookings rejected the access token twice.");
}

/** "15-Dec-2026 00:00:00", the format the API takes. */
function zohoDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hourCycle: "h23", year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

/** The appointments starting between two moments (short form: no meeting links, no custom answers). */
export async function fetchAppointments(from: Date, to: Date, options: { serviceId?: string; customerEmail?: string; timeZone?: string } = {}): Promise<Json[]> {
  const zone = options.timeZone ?? "Asia/Kolkata";
  const all: Json[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const data: Record<string, unknown> = { from_time: zohoDate(from, zone), to_time: zohoDate(to, zone), page, per_page: 100 };
    if (options.serviceId) data.service_id = options.serviceId;
    if (options.customerEmail) data.customer_email = options.customerEmail;
    const result = (await call("fetchappointment", { method: "POST", body: new URLSearchParams({ data: JSON.stringify(data) }) })) as { response?: unknown; next_page_available?: boolean };
    const rows = Array.isArray(result?.response) ? (result.response as Json[]) : [];
    all.push(...rows);
    if (!result?.next_page_available || !rows.length) break;
  }
  return all;
}

/** One appointment in full: meeting links and the booking form's answers (pgs_ref). */
export async function getAppointment(bookingId: string): Promise<Json> {
  const result = await call(`getappointment?booking_id=${encodeURIComponent(bookingId.replace(/^#/, ""))}`, { method: "GET" });
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Zoho Bookings returned no appointment.");
  return result as Json;
}
