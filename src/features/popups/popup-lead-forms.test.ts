import { beforeEach, describe, expect, it, vi } from "vitest";

const LISTS: Record<string, string[]> = {
  "planning-to-study": ["MS/Masters Abroad", "MA/Masters Abroad"],
  country: ["USA", "India"],
  "course-level": ["Master’s", "PhD"],
  "medical-prep": ["1st year Prep", "2nd year Prep"],
  "financial-blueprint": ["Shortlisting countries", "Applying now"],
  "partnership-aiming": ["University Visits", "Student pathways"],
  "rotation-aims": ["My profile strength for USCE"],
  "rotation-best": ["Pre-Step 1", "Pre-Step 2"]
};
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
  loadPopupLabels: async (key: string) => LISTS[key]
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

const contact = { name: "Priya Sharma", email: "Priya@Example.com", phone: "", sourcePage: "/scholarship" };
const savedContact = { name: "Priya Sharma", email: "priya@example.com", phone: null, source_page: "/scholarship" };

const POPUPS = [
  {
    path: "apply-pgs",
    table: "apply_pgs_leads",
    source: "APPLY PGS",
    form: "Apply with PGS",
    answers: { planningToStudy: "MA/Masters Abroad" },
    columns: { planning_to_study: "MA/Masters Abroad" },
    mail: ["Planning to study: MA/Masters Abroad"],
    load: () => import("@/app/api/apply-pgs/route")
  },
  {
    path: "scholarship",
    table: "scholarship_leads",
    source: "SCHOLARSHIP",
    form: "Scholarship",
    answers: { country: "India", courseLevel: "PhD" },
    columns: { country: "India", course_level: "PhD" },
    mail: ["Country aiming for: India", "Course level: PhD"],
    load: () => import("@/app/api/scholarship/route")
  },
  {
    path: "medical-finance",
    table: "medical_finance_leads",
    source: "MEDICAL_PATHWAY_FINANCE",
    form: "Medical finance",
    answers: { prepStage: "2nd year Prep" },
    columns: { prep_stage: "2nd year Prep" },
    mail: ["Describes them best: 2nd year Prep"],
    load: () => import("@/app/api/medical-finance/route")
  },
  {
    path: "financial-blueprint",
    table: "financial_leads",
    source: "FINANCIAL_BLUEPRINTS",
    form: "Financial blueprint",
    answers: { studyStage: "Applying now" },
    columns: { study_stage: "Applying now" },
    mail: ["Describes them best: Applying now"],
    load: () => import("@/app/api/financial-blueprint/route")
  },
  {
    path: "partnership",
    table: "partnership_leads",
    source: "PARTNERSHIP_ENQUIRY",
    form: "Partnership",
    answers: { aiming: ["University Visits", "Student pathways"] },
    columns: { aiming: ["University Visits", "Student pathways"] },
    mail: ["Aiming to sort out: University Visits, Student pathways"],
    load: () => import("@/app/api/partnership/route")
  },
  {
    path: "rotation-enquiry",
    table: "rotation_enquiry_leads",
    source: "ROTATION_ENQUIRY",
    form: "Rotation enquiry",
    answers: { aiming: ["My profile strength for USCE"], describesBest: "Pre-Step 2" },
    columns: { aiming: ["My profile strength for USCE"], describes_best: "Pre-Step 2" },
    mail: ["Aiming to sort out: My profile strength for USCE", "Describes them best: Pre-Step 2"],
    load: () => import("@/app/api/rotation-enquiry/route")
  },
  {
    path: "rotation-documents",
    table: "rotation_document_leads",
    source: "ROTATION_DOCUMENTS",
    form: "Rotation documents",
    answers: { describesBest: "Pre-Step 1" },
    columns: { describes_best: "Pre-Step 1" },
    mail: ["Describes them best: Pre-Step 1"],
    load: () => import("@/app/api/rotation-documents/route")
  }
];

beforeEach(() => {
  inserted.length = updates.length = background.length = 0;
  createZohoLead.mockReset().mockResolvedValue({ ok: true, id: "zoho-9" });
  sendResendEmail.mockReset().mockResolvedValue({ ok: true });
});

describe.each(POPUPS)("POST /api/$path", ({ path, table, source, form, answers, columns, mail, load }) => {
  const send = async (body: unknown) => {
    const { POST } = await load();
    return POST(new Request(`http://localhost/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  };
  const errorFields = async (response: Response) => Object.keys(((await response.json()) as { errors: object }).errors).sort();

  it(`saves the lead in ${table}; Zoho gets ${source} without the answers; the team gets them by email`, async () => {
    const response = await send({ ...contact, ...answers });
    expect(response.status).toBe(201);
    expect(inserted).toEqual([{ table, row: { ...savedContact, ...columns, lead_source: source } }]);

    await background[0]?.();
    const lead = createZohoLead.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(lead).toMatchObject({ name: "Priya Sharma", email: "priya@example.com", leadSource: source, form });
    for (const answer of Object.values(answers).flat()) expect(JSON.stringify(lead)).not.toContain(answer);
    expect(updates[0]).toMatchObject({ zoho_lead_id: "zoho-9", sync_status: "SUCCESS" });

    const { text } = sendResendEmail.mock.calls[0]?.[0] as { text: string };
    for (const line of mail) expect(text).toContain(line);
    expect(updates[1]).toEqual({ email_status: "SENT" });
  });

  // Switches may all be off, so only the dropdowns are required.
  it("needs a name, an email and every dropdown", async () => {
    const response = await send({});
    expect(response.status).toBe(422);
    expect(await errorFields(response)).toEqual([...Object.keys(answers).filter((key) => key !== "aiming"), "email", "name"].sort());
    expect(inserted).toEqual([]);
  });

  it.each(Object.keys(answers))("refuses a %s that is not in its list", async (field) => {
    const response = await send({ ...contact, ...answers, [field]: field === "aiming" ? ["Atlantis"] : "Atlantis" });
    expect(response.status).toBe(422);
    expect(await errorFields(response)).toEqual([field]);
    expect(inserted).toEqual([]);
  });
});
