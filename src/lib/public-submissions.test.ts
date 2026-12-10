import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, insert, consumeRateLimit } = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), consumeRateLimit: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ from }) }));
vi.mock("@/lib/server-security", () => ({ consumeRateLimit, logServerError: vi.fn() }));
vi.mock("@/lib/integrations/lead-provider", () => ({ leadProvider: { submit: vi.fn() } }));

import { handlePublicSubmission } from "@/lib/public-submissions";

const request = (fields: Record<string, string>) =>
  new NextRequest("https://pgs.test/api/form", { method: "POST", body: JSON.stringify({ page: "contact", form: "contactform", fields }) });
const person = { name: "Asha", email: "asha@example.test", phone: "12345" };

beforeEach(() => {
  vi.clearAllMocks();
  insert.mockResolvedValue({ error: null });
  from.mockReturnValue({ insert });
  consumeRateLimit.mockResolvedValue({ allowed: true, configured: true });
});

describe("public form submissions", () => {
  it.each([
    ["enquiry", "enquiries"],
    ["lead", "lead_submissions"],
    ["study-journey", "study_journey_enquiries"],
    ["deadline-subscription", "deadline_subscriptions"]
  ] as const)("saves a %s with the server client", async (kind, table) => {
    const response = await handlePublicSubmission(request(person), kind);
    expect(response.status).toBe(201);
    expect(from).toHaveBeenCalledWith(table);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("saves nothing when the rate limit is reached", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, configured: true });
    expect((await handlePublicSubmission(request(person), "lead")).status).toBe(429);
    expect(from).not.toHaveBeenCalled();
  });

  it("saves nothing when the email is invalid", async () => {
    expect((await handlePublicSubmission(request({ ...person, email: "nope" }), "lead")).status).toBe(422);
    expect(from).not.toHaveBeenCalled();
  });
});
