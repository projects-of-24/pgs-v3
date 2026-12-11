import "server-only";

/**
 * Zoho CRM — Leads "Create Lead" (India data centre by default).
 * Credentials are server-only env vars: ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET (shared with Zoho
 * Meeting) and CRM's own ZOHO_CRM_REFRESH_TOKEN (scope ZohoCRM.modules.leads.CREATE). The older
 * ZOHO_REFRESH_TOKEN still works when ZOHO_CRM_REFRESH_TOKEN is not set.
 */

const DEFAULT_ACCOUNTS_URL = "https://accounts.zoho.in";
const DEFAULT_API_DOMAIN = "https://www.zohoapis.in";
const REQUEST_TIMEOUT_MS = 8_000;

export type ZohoLeadInput = {
  name: string;
  email: string;
  /** Left out when the visitor gave none. */
  phone?: string | null;
  /** Join the Team only. */
  referralInterest?: string;
  leadSource: string;
  company: string;
  sourcePage?: string | null;
  /** The website form, for the lead's description. */
  form?: string;
};

export type ZohoResult = { ok: true; id: string } | { ok: false; error: string };

/** One name box → Zoho's First_Name / Last_Name. Last_Name is mandatory, so a one-word name goes there. */
export function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: "", lastName: parts[0] ?? "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] ?? "" };
}

export function buildZohoLeadPayload(input: ZohoLeadInput) {
  const { firstName, lastName } = splitName(input.name);
  const record: Record<string, string> = {
    Last_Name: lastName,
    Email: input.email,
    Company: input.company,
    Lead_Source: input.leadSource
  };
  if (input.phone) record.Mobile = input.phone;
  if (input.referralInterest) record.Referral_Interest = input.referralInterest;
  if (firstName) record.First_Name = firstName;
  if (input.sourcePage) record.Description = `Website ${input.form ?? "Join the Team"} popup: ${input.sourcePage}`;
  return { data: [record], trigger: ["workflow"] };
}

type TokenCache = { token: string; expiresAt: number };
let tokenCache: TokenCache | null = null;

function zohoConfig() {
  const clientId = process.env.ZOHO_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOHO_CLIENT_SECRET?.trim();
  const refreshToken = process.env.ZOHO_CRM_REFRESH_TOKEN?.trim() || process.env.ZOHO_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) return null;
  return {
    clientId,
    clientSecret,
    refreshToken,
    accountsUrl: (process.env.ZOHO_ACCOUNTS_URL?.trim() || DEFAULT_ACCOUNTS_URL).replace(/\/$/, ""),
    apiDomain: (process.env.ZOHO_API_DOMAIN?.trim() || DEFAULT_API_DOMAIN).replace(/\/$/, "")
  };
}

export function isZohoConfigured(): boolean {
  return zohoConfig() !== null;
}

async function accessToken(config: NonNullable<ReturnType<typeof zohoConfig>>, forceRefresh = false): Promise<string> {
  if (!forceRefresh && tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken
  });
  const response = await fetch(`${config.accountsUrl}/oauth/v2/token`, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store"
  });
  const result = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !result.access_token) {
    throw new Error(`Zoho token refresh failed: ${result.error ?? `HTTP ${response.status}`}`);
  }
  tokenCache = { token: result.access_token, expiresAt: Date.now() + (result.expires_in ?? 3600) * 1000 };
  return result.access_token;
}

type ZohoCreateResponse = {
  data?: Array<{ code?: string; status?: string; message?: string; details?: { id?: string; api_name?: string } }>;
  code?: string;
  message?: string;
};

export async function createZohoLead(input: ZohoLeadInput): Promise<ZohoResult> {
  const config = zohoConfig();
  if (!config) return { ok: false, error: "Zoho CRM is not configured on this server." };
  const payload = JSON.stringify(buildZohoLeadPayload(input));

  try {
    for (const forceRefresh of [false, true]) {
      const token = await accessToken(config, forceRefresh);
      const response = await fetch(`${config.apiDomain}/crm/v8/Leads`, {
        method: "POST",
        headers: { Authorization: `Zoho-oauthtoken ${token}`, "content-type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store"
      });
      const result = (await response.json().catch(() => ({}))) as ZohoCreateResponse;
      // Expired / revoked access token: refresh once and retry.
      if (response.status === 401 && !forceRefresh) {
        tokenCache = null;
        continue;
      }
      const row = result.data?.[0];
      if (row?.status === "success" && row.details?.id) return { ok: true, id: row.details.id };
      const reason = row?.message ?? result.message ?? `HTTP ${response.status}`;
      const field = row?.details?.api_name ? ` (${row.details.api_name})` : "";
      return { ok: false, error: `${row?.code ?? result.code ?? "ERROR"}: ${reason}${field}`.slice(0, 500) };
    }
    return { ok: false, error: "Zoho rejected the access token twice." };
  } catch (error) {
    return { ok: false, error: (error instanceof Error ? error.message : "Zoho request failed.").slice(0, 500) };
  }
}
