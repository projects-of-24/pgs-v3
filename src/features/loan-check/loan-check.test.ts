import { beforeEach, describe, expect, it, vi } from "vitest";
import { validateLoanCheck } from "./loan-check-fields";

const inserted: Array<{ table: string; row: Record<string, unknown> }> = [];
const updates: Array<Record<string, unknown>> = [];
const background: Array<() => Promise<void>> = [];
const createZohoLead = vi.fn();
const sendResendEmail = vi.fn();

vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: (task: () => Promise<void>) => background.push(task) }));
vi.mock("@/lib/email-domain", () => ({ emailDomainAcceptsMail: async () => true }));
vi.mock("@/lib/integrations/zoho-crm", () => ({ createZohoLead: (input: unknown) => createZohoLead(input) }));
vi.mock("@/lib/integrations/resend-mail", () => ({ escapeHtml: (v: string) => v, sendResendEmail: (mail: unknown) => sendResendEmail(mail) }));
vi.mock("@/lib/server-security", () => ({ consumeRateLimit: async () => ({ allowed: true, configured: true }), logServerError: () => {} }));
vi.mock("@/lib/popups-server", () => ({
  loadPopupLabels: async (key: string) => (key === "loan-aiming" ? ["Am I eligible for a loan?", "How much loan can I get?"] : ["USA", "India"])
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      const saved = () => ({ id: "lead-1", sync_status: "PENDING", sync_attempts: 0, email_status: "PENDING", zoho_lead_id: null, sync_error: null, ...inserted.at(-1)?.row, ...Object.assign({}, ...updates) });
      return {
        insert: (row: Record<string, unknown>) => { inserted.push({ table, row }); return { select: () => ({ single: async () => ({ data: saved(), error: null }) }) }; },
        update: (values: Record<string, unknown>) => { updates.push(values); return { eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: saved(), error: null }) }) }) }; }
      };
    }
  })
}));

const valid = { name: "Priya Sharma", email: "Priya@Example.com", phone: "", aiming: ["Am I eligible for a loan?"], country: "India", sourcePage: "/finance" };

async function send(body: unknown) {
  const { POST } = await import("@/app/api/loan-check/route");
  return POST(new Request("http://localhost/api/loan-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

beforeEach(() => {
  inserted.length = updates.length = background.length = 0;
  createZohoLead.mockReset().mockResolvedValue({ ok: true, id: "zoho-9" });
  sendResendEmail.mockReset().mockResolvedValue({ ok: true });
});

describe("validateLoanCheck", () => {
  it("accepts a form without a phone", () => {
    expect(validateLoanCheck(valid)).toEqual({ ok: true, value: { ...valid, email: "priya@example.com", phone: null } });
  });

  it("checks the phone when one is given", () => {
    const result = validateLoanCheck({ ...valid, phone: "12345" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toEqual(["phone"]);
  });

  it("allows every switch off, and needs name, email and country", () => {
    expect(validateLoanCheck({ ...valid, aiming: [] }).ok).toBe(true);
    const result = validateLoanCheck({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["country", "email", "name"]);
  });
});

describe("POST /api/loan-check", () => {
  it("saves everything in loan_leads and keeps aims and country out of Zoho", async () => {
    const response = await send(valid);
    expect(response.status).toBe(201);
    expect(inserted).toEqual([{
      table: "loan_leads",
      row: { name: "Priya Sharma", email: "priya@example.com", phone: null, aiming: ["Am I eligible for a loan?"], country: "India", lead_source: "LOAN", source_page: "/finance" }
    }]);

    await background[0]?.();
    const zoho = createZohoLead.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(zoho).toMatchObject({ name: "Priya Sharma", email: "priya@example.com", leadSource: "LOAN", form: "Loan check" });
    expect(JSON.stringify(zoho)).not.toMatch(/India|eligible/);
    expect(updates[0]).toMatchObject({ zoho_lead_id: "zoho-9", sync_status: "SUCCESS" });

    const mail = sendResendEmail.mock.calls[0]?.[0] as { text: string };
    expect(mail.text).toContain("Study country: India");
    expect(mail.text).toContain("Aiming to sort out: Am I eligible for a loan?");
    expect(updates[1]).toEqual({ email_status: "SENT" });
  });

  it("still emails the team when Zoho fails", async () => {
    createZohoLead.mockResolvedValue({ ok: false, error: "down" });
    await send(valid);
    await background[0]?.();
    expect(updates[0]).toMatchObject({ sync_status: "FAILED", sync_error: "down" });
    expect((sendResendEmail.mock.calls[0]?.[0] as { text: string }).text).toContain("Zoho sync FAILED: down");
  });

  it.each([[{ country: "Atlantis" }, "country"], [{ aiming: ["Free money"] }, "aiming"]])("refuses an option that is not in the list: %j", async (change, field) => {
    const response = await send({ ...valid, ...change });
    expect(response.status).toBe(422);
    expect(Object.keys(((await response.json()) as { errors: object }).errors)).toEqual([field]);
    expect(inserted).toEqual([]);
  });
});
