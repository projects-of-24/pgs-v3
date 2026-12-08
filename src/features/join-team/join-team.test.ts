import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_REFERRAL_INTEREST, emailError, nameError, phoneError, REFERRAL_INTERESTS, validateJoinTeam } from "./join-team-fields";
import { buildZohoLeadPayload, createZohoLead, splitName } from "@/lib/integrations/zoho-crm";

const valid = { name: "Priya Sharma", email: "Priya@Example.com", phone: "+91 98000 00000", referralInterest: "Reshare Courses", sourcePage: "/about" };

describe("validateJoinTeam", () => {
  it("accepts a complete submission and normalises it", () => {
    const result = validateJoinTeam(valid);
    expect(result).toEqual({ ok: true, value: { ...valid, email: "priya@example.com" } });
  });

  it("requires name, email and phone (phone is required on desktop and mobile)", () => {
    const result = validateJoinTeam({ name: "  ", email: "nope", phone: "", referralInterest: "Reshare Courses" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["email", "name", "phone"]);
  });

  it("rejects phone numbers that are too short or contain letters", () => {
    expect(validateJoinTeam({ ...valid, phone: "12345" }).ok).toBe(false);
    expect(validateJoinTeam({ ...valid, phone: "98000abc00" }).ok).toBe(false);
  });

  it.each(["SANDHIYA", "Raj", "Priya Sharma", "Anjali Devi Rao"])("accepts name %s", (name) => expect(nameError(name)).toBe(""));

  it.each([["Ra", "at least 3"], ["R J", "at least 3"], ["Priya2", "letters and spaces"], ["O'Brien", "letters and spaces"], ["A".repeat(51), "up to 50"]])(
    "rejects name %s",
    (name, message) => expect(nameError(name)).toContain(message)
  );

  it.each(["6383833080", "+916383833080", "+91 63838 33080", "916383833080", "06383833080", "+44 7700 900123", "+1 (415) 555-0100"])(
    "accepts phone %s",
    (phone) => expect(phoneError(phone)).toBe("")
  );

  it.each(["1234567890", "638383308", "63838330801", "+91 1234567890", "+12345", "98000-abc-00", "5555555555"])(
    "rejects phone %s",
    (phone) => expect(phoneError(phone)).not.toBe("")
  );

  it.each(["sandhiya22062001@gmail.com", "a.b+tag@sub.example.co.in", "x_y@domain.io"])(
    "accepts email %s",
    (email) => expect(emailError(email)).toBe("")
  );

  it.each(["sandhiya22062001@gmaasdasdasil.asdasdasdasdas", "a@example.comm", "a@example.cmo"])(
    "rejects made-up ending %s",
    (email) => expect(emailError(email)).toContain("after the last dot")
  );

  it.each(["plain", "a@b", "a@b.c", "a..b@example.com", ".a@example.com", "a@-example.com", "a@example..com", "a b@example.com", "a@example.c0m"])(
    "rejects email %s",
    (email) => expect(emailError(email)).not.toBe("")
  );

  it("only allows the three referral options, with Reshare Courses as default", () => {
    expect(DEFAULT_REFERRAL_INTEREST).toBe("Reshare Courses");
    expect(REFERRAL_INTERESTS).toEqual(["Reshare Courses", "Introduce Students", "University Tie-Up"]);
    expect(validateJoinTeam({ ...valid, referralInterest: "Reshare Webinars" }).ok).toBe(false);
  });
});

describe("splitName (Zoho Last_Name is mandatory)", () => {
  it.each([
    ["Priya Sharma", "Priya", "Sharma"],
    ["Priya", "", "Priya"],
    ["Anjali Devi Rao", "Anjali Devi", "Rao"],
    ["  priya   ", "", "priya"]
  ])("%s", (input, firstName, lastName) => {
    expect(splitName(input)).toEqual({ firstName, lastName });
  });
});

describe("buildZohoLeadPayload", () => {
  it("maps the popup to the confirmed Zoho field API names", () => {
    const payload = buildZohoLeadPayload({
      name: "Priya Sharma", email: "priya@example.com", phone: "+91 98000 00000",
      referralInterest: "Introduce Students", leadSource: "JOIN THE TEAM", company: "orualthouse.studio", sourcePage: "/about"
    });
    expect(payload).toEqual({
      data: [{
        First_Name: "Priya", Last_Name: "Sharma", Email: "priya@example.com", Mobile: "+91 98000 00000",
        Company: "orualthouse.studio", Lead_Source: "JOIN THE TEAM", Referral_Interest: "Introduce Students",
        Description: "Website Join the Team popup: /about"
      }],
      trigger: ["workflow"]
    });
  });

  it("omits First_Name for a one-word name", () => {
    const [record] = buildZohoLeadPayload({ name: "Priya", email: "p@x.io", phone: "9800000000", referralInterest: "Reshare Courses", leadSource: "JOIN THE TEAM", company: "c" }).data;
    expect(record).not.toHaveProperty("First_Name");
    expect(record?.Last_Name).toBe("Priya");
  });
});

describe("createZohoLead", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.ZOHO_CLIENT_ID = "id";
    process.env.ZOHO_CLIENT_SECRET = "secret";
    process.env.ZOHO_CRM_REFRESH_TOKEN = "refresh";
    delete process.env.ZOHO_REFRESH_TOKEN;
  });
  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });
  const input = { name: "Priya Sharma", email: "p@x.io", phone: "9800000000", referralInterest: "Reshare Courses", leadSource: "JOIN THE TEAM", company: "c" };

  it("returns the Zoho lead id on success, using the India endpoints", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ code: "SUCCESS", status: "success", details: { id: "5725767000001234001" } }] }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(createZohoLead(input)).resolves.toEqual({ ok: true, id: "5725767000001234001" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://accounts.zoho.in/oauth/v2/token");
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe("https://www.zohoapis.in/crm/v8/Leads");
  });

  it("returns Zoho's error so it can be stored and retried", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ code: "MANDATORY_NOT_FOUND", status: "error", message: "required field not found", details: { api_name: "Company" } }] }), { status: 400 })
    ));
    const result = await createZohoLead(input);
    expect(result).toEqual({ ok: false, error: "MANDATORY_NOT_FOUND: required field not found (Company)" });
  });

  it("still accepts the older ZOHO_REFRESH_TOKEN", async () => {
    delete process.env.ZOHO_CRM_REFRESH_TOKEN;
    process.env.ZOHO_REFRESH_TOKEN = "old";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "tok2", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ status: "success", details: { id: "1" } }] }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules(); // a fresh token cache, so the token request is made
    const fresh = await import("@/lib/integrations/zoho-crm");
    await expect(fresh.createZohoLead(input)).resolves.toEqual({ ok: true, id: "1" });
    const tokenBody = fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(tokenBody.get("refresh_token")).toBe("old");
  });

  it("reports missing configuration without calling Zoho", async () => {
    delete process.env.ZOHO_CRM_REFRESH_TOKEN;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createZohoLead(input)).resolves.toEqual({ ok: false, error: "Zoho CRM is not configured on this server." });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
