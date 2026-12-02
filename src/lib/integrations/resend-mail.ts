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
