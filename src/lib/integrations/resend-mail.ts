import "server-only";

/** Resend transactional email (server-only). Needs RESEND_API_KEY and a sender on a verified domain. */

export type MailResult = { ok: true; id: string } | { ok: false; error: string };

export type MailMessage = { from: string; to: string[]; subject: string; html: string; text: string };

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Many separate emails in as few calls as possible (Resend batch: up to 100 per call, one request
 * against the rate limit). One result per message, in order. A failed call fails its whole chunk.
 */
export async function sendResendBatch(messages: MailMessage[]): Promise<MailResult[]> {
  if (messages.length === 1) return [await sendResendEmail(messages[0]!)];
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return messages.map(() => ({ ok: false as const, error: "Resend is not configured on this server." }));
  const results: MailResult[] = [];
  for (let start = 0; start < messages.length; start += 100) {
    const chunk = messages.slice(start, start + 100);
    try {
      const response = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store"
      });
      const result = (await response.json().catch(() => ({}))) as { data?: Array<{ id?: string }>; message?: string; name?: string };
      if (response.ok && Array.isArray(result.data) && result.data.length === chunk.length) {
        results.push(...result.data.map((row) => (row.id ? { ok: true as const, id: row.id } : { ok: false as const, error: "No id returned." })));
      } else {
        const error = `${result.name ?? `HTTP ${response.status}`}: ${result.message ?? "batch send failed"}`.slice(0, 500);
        results.push(...chunk.map(() => ({ ok: false as const, error })));
      }
    } catch (error) {
      const text = (error instanceof Error ? error.message : "Resend batch request failed.").slice(0, 500);
      results.push(...chunk.map(() => ({ ok: false as const, error: text })));
    }
  }
  return results;
}

export async function sendResendEmail(message: MailMessage): Promise<MailResult> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { ok: false, error: "Resend is not configured on this server." };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store"
    });
    const result = (await response.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (response.ok && result.id) return { ok: true, id: result.id };
    return { ok: false, error: `${result.name ?? `HTTP ${response.status}`}: ${result.message ?? "send failed"}`.slice(0, 500) };
  } catch (error) {
    return { ok: false, error: (error instanceof Error ? error.message : "Resend request failed.").slice(0, 500) };
  }
}
