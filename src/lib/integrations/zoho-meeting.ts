import "server-only";

/**
 * Zoho Meeting (Zoho One; India data centre by default). Server-only.
 *
 * Same Zoho client as Zoho CRM (ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET), with Meeting's own refresh
 * token, ZOHO_WEBINAR_REFRESH_TOKEN, made by the organiser account (a Zoho Meeting org admin).
 * Scopes: ZohoMeeting.meeting.CREATE, .READ, .UPDATE, .DELETE and ZohoMeeting.manageOrg.READ.
 * Nothing is sent unless ZOHO_MEETING_ENABLED=true. See docs/ZOHO-MEETING-SETUP.md.
 */

const DEFAULT_ACCOUNTS_URL = "https://accounts.zoho.in";
const DEFAULT_API_URL = "https://meeting.zoho.in/api/v2";
const DEFAULT_TIMEZONE = "Asia/Kolkata";
const REQUEST_TIMEOUT_MS = 10_000;

export type ZohoMeetingInput = {
  title: string;
  description: string | null;
  scheduledAt: string;
  durationMins: number;
  creatorName: string | null;
  courseTitle: string | null;
  /** The teacher's Zoho user id, when PGS knows it; otherwise the organiser hosts. */
  presenterZuid: string | null;
};

export type ZohoMeetingCreated = { key: string; joinLink: string | null; startLink: string | null; embedUrl: string | null };
export type ZohoOutcome<T> = { ok: true; value: T } | { ok: false; error: string };

function meetingConfig() {
  const clientId = process.env.ZOHO_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOHO_CLIENT_SECRET?.trim();
  const refreshToken = process.env.ZOHO_WEBINAR_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) return null;
  return {
    clientId,
    clientSecret,
    refreshToken,
    accountsUrl: (process.env.ZOHO_MEETING_ACCOUNTS_URL?.trim() || process.env.ZOHO_ACCOUNTS_URL?.trim() || DEFAULT_ACCOUNTS_URL).replace(/\/$/, ""),
    apiUrl: (process.env.ZOHO_MEETING_API_URL?.trim() || DEFAULT_API_URL).replace(/\/$/, ""),
    zsource: process.env.ZOHO_MEETING_ZSOURCE?.trim() || "PGS",
    zsoid: process.env.ZOHO_MEETING_ZSOID?.trim() || null,
    timezone: process.env.ZOHO_MEETING_TIMEZONE?.trim() || DEFAULT_TIMEZONE,
    formBody: process.env.ZOHO_MEETING_BODY?.trim() === "form"
  };
}
type Config = NonNullable<ReturnType<typeof meetingConfig>>;

/** Configured and switched on. */
export function isZohoMeetingEnabled(): boolean {
  return process.env.ZOHO_MEETING_ENABLED?.trim() === "true" && meetingConfig() !== null;
}

/** Zoho's start time: "Dec 30, 2026 07:23 PM", the wall clock in the given time zone. */
export function zohoStartTime(iso: string, timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("month")} ${part("day")}, ${part("year")} ${part("hour")}:${part("minute")} ${part("dayPeriod").toUpperCase()}`;
}

/** The create body. Agenda carries what it covers, who presents and the course. */
export function buildZohoMeetingSession(input: ZohoMeetingInput, presenter: string, timeZone = DEFAULT_TIMEZONE) {
  const lines = [
    input.description?.trim() || null,
    input.creatorName ? `Presented by ${input.creatorName}` : null,
    input.courseTitle ? `Course: ${input.courseTitle}` : null
  ].filter(Boolean);
  return {
    session: {
      topic: input.title.trim().slice(0, 150),
      agenda: lines.join("\n\n").slice(0, 2000),
      presenter,
      startTime: zohoStartTime(input.scheduledAt, timeZone),
      duration: input.durationMins * 60_000,
      timezone: timeZone
    }
  };
}

type TokenCache = { token: string; expiresAt: number };
let tokenCache: TokenCache | null = null;
let orgCache: { zsoid: string; zuid: string } | null = null;

async function accessToken(config: Config, forceRefresh = false): Promise<string> {
  if (!forceRefresh && tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;
  const response = await fetch(`${config.accountsUrl}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store"
  });
  const result = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; expires_in_sec?: number; error?: string };
  if (!response.ok || !result.access_token) throw new Error(`Zoho token refresh failed: ${result.error ?? `HTTP ${response.status}`}`);
  const seconds = result.expires_in_sec ?? (result.expires_in && result.expires_in > 100_000 ? result.expires_in / 1000 : result.expires_in) ?? 3600;
  tokenCache = { token: result.access_token, expiresAt: Date.now() + seconds * 1000 };
  return result.access_token;
}

type ZohoError = { error?: { code?: number | string; errorCode?: number | string; message?: string; key?: string } | string; message?: string };

function errorText(status: number, body: unknown): string {
  const b = (body ?? {}) as ZohoError;
  if (typeof b.error === "string") return `${b.error} (HTTP ${status})`;
  const e = b.error;
  const code = e?.key ?? e?.message ?? b.message;
  const number = e?.errorCode ?? e?.code;
  return `${code ?? "Zoho error"}${number ? ` ${number}` : ""} (HTTP ${status})`;
}

/** One call with the access token; refreshes it once on 401. */
async function zohoCall(config: Config, method: string, path: string, json?: unknown): Promise<{ status: number; body: unknown }> {
  for (const forceRefresh of [false, true]) {
    const token = await accessToken(config, forceRefresh);
    const headers: Record<string, string> = { Authorization: `Zoho-oauthtoken ${token}`, "X-ZSOURCE": config.zsource };
    let body: string | URLSearchParams | undefined;
    if (json !== undefined) {
      if (config.formBody) {
        body = new URLSearchParams({ JSONString: JSON.stringify(json) });
      } else {
        headers["content-type"] = "application/json;charset=UTF-8";
        body = JSON.stringify(json);
      }
    }
    const response = await fetch(`${config.apiUrl}${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store"
    });
    const parsed: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    if (response.status === 401 && !forceRefresh) {
      tokenCache = null;
      continue;
    }
    return { status: response.status, body: parsed };
  }
  throw new Error("Zoho rejected the access token twice.");
}

/** The organiser's org id (zsoid) and user id (zuid), from user.json once. */
async function organiser(config: Config): Promise<{ zsoid: string; zuid: string }> {
  if (orgCache) return orgCache;
  const { status, body } = await zohoCall(config, "GET", "/user.json");
  const details = (body as { userDetails?: { zsoid?: number | string; zuid?: number | string } } | null)?.userDetails;
  if (status !== 200 || details?.zsoid == null || details.zuid == null) throw new Error(`Zoho organiser details: ${errorText(status, body)}`);
  orgCache = { zsoid: config.zsoid ?? String(details.zsoid), zuid: String(details.zuid) };
  return orgCache;
}

function failure(error: unknown): { ok: false; error: string } {
  return { ok: false, error: (error instanceof Error ? error.message : "Zoho request failed.").slice(0, 500) };
}

type ZohoSession = {
  meetingKey?: string | number;
  topic?: string;
  startTime?: string;
  joinLink?: string;
  startLink?: string;
  meetingEmbedUrl?: string;
};

function created(session: ZohoSession | undefined): ZohoMeetingCreated | null {
  const key = session?.meetingKey;
  if (key === undefined || key === null || String(key).trim() === "") return null;
  return {
    key: String(key),
    joinLink: session?.joinLink ?? null,
    startLink: session?.startLink ?? null,
    embedUrl: session?.meetingEmbedUrl ?? null
  };
}

/** The embed URL, from the meeting's details (the create answer does not carry it). */
async function withEmbedUrl(config: Config, zsoid: string, made: ZohoMeetingCreated): Promise<ZohoMeetingCreated> {
  if (made.embedUrl) return made;
  try {
    const { status, body } = await zohoCall(config, "GET", `/${zsoid}/sessions/${encodeURIComponent(made.key)}.json`);
    const embed = (body as { session?: ZohoSession } | null)?.session?.meetingEmbedUrl;
    return status === 200 && embed ? { ...made, embedUrl: embed } : made;
  } catch {
    return made; // the join link still works; the page falls back to it
  }
}

export async function createZohoMeeting(input: ZohoMeetingInput): Promise<ZohoOutcome<ZohoMeetingCreated>> {
  const config = meetingConfig();
  if (!config) return { ok: false, error: "Zoho Meeting is not configured on this server." };
  try {
    const org = await organiser(config);
    const body = buildZohoMeetingSession(input, input.presenterZuid ?? org.zuid, config.timezone);
    let result = await zohoCall(config, "POST", `/${org.zsoid}/sessions.json`, body);
    // A teacher's zuid Zoho will not take: the organiser hosts instead, and the teacher is made co-host in Zoho.
    if (input.presenterZuid && result.status >= 400 && result.status < 500 && result.status !== 401) {
      body.session.presenter = org.zuid;
      result = await zohoCall(config, "POST", `/${org.zsoid}/sessions.json`, body);
    }
    const made = created((result.body as { session?: ZohoSession } | null)?.session);
    if ((result.status === 200 || result.status === 201) && made) return { ok: true, value: await withEmbedUrl(config, org.zsoid, made) };
    return { ok: false, error: `Create meeting: ${errorText(result.status, result.body)}`.slice(0, 500) };
  } catch (error) {
    return failure(error);
  }
}

/**
 * An upcoming meeting already on Zoho with this topic and start, if any. Used before a retried
 * create, in case the first try reached Zoho but its answer was lost. Null when none or unknown.
 */
export async function findZohoMeeting(title: string, scheduledAt: string): Promise<ZohoMeetingCreated | null> {
  const config = meetingConfig();
  if (!config) return null;
  try {
    const org = await organiser(config);
    const { status, body } = await zohoCall(config, "GET", `/${org.zsoid}/sessions.json?listtype=upcoming&index=1&count=100`);
    if (status !== 200) return null;
    const sessions = (body as { session?: ZohoSession[] } | null)?.session ?? [];
    const start = zohoStartTime(scheduledAt, config.timezone);
    const topic = title.trim().slice(0, 150);
    const match = sessions.find((s) => s.topic?.trim() === topic && (s.startTime ?? "").startsWith(start));
    const made = created(match);
    return made ? await withEmbedUrl(config, org.zsoid, made) : null;
  } catch {
    return null;
  }
}

/** Deletes the meeting on Zoho. Already gone counts as done. */
export async function deleteZohoMeeting(key: string): Promise<ZohoOutcome<null>> {
  const config = meetingConfig();
  if (!config) return { ok: false, error: "Zoho Meeting is not configured on this server." };
  try {
    const org = await organiser(config);
    const { status, body } = await zohoCall(config, "DELETE", `/${org.zsoid}/sessions/${encodeURIComponent(key)}.json`);
    if (status === 200 || status === 204 || status === 404) return { ok: true, value: null };
    if (/INVALID_MEETING_KEY|INVALID_SESSION/.test(JSON.stringify(body ?? ""))) return { ok: true, value: null };
    return { ok: false, error: `Delete meeting: ${errorText(status, body)}`.slice(0, 500) };
  } catch (error) {
    return failure(error);
  }
}
