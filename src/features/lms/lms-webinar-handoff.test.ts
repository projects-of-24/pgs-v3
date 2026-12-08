import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildZohoMeetingSession, zohoStartTime } from "@/lib/integrations/zoho-meeting";
import { handleHandoffJob, type HandoffDeps, type HandoffJob } from "@/features/lms/lms-webinar-handoff";
import { buildWebinarMail, webinarJoinUrl, webinarWhen } from "@/features/lms/lms-webinar-mail";
import { webinarZohoState } from "@/features/lms/lms-community";

const START = "2026-12-30T13:53:00+00:00";

function job(overrides: Partial<HandoffJob> = {}, webinar: Partial<HandoffJob["webinar"]> = {}): HandoffJob {
  return {
    job_id: 1,
    action: "create",
    attempts: 1,
    create_status: "processing",
    recipients: [],
    ...overrides,
    webinar: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Visa Q&A",
      description: "Bring your questions.",
      status: "scheduled",
      scheduled_at: START,
      duration_mins: 60,
      course_title: "Brand Identity Basics",
      creator_name: "Asha Teacher",
      creator_email: "asha@example.test",
      presenter_zuid: null,
      cancel_reason: null,
      zoho_key: null,
      start_link: "https://meeting.zoho.in/meeting-start?key=1",
      join_link: "https://meeting.zoho.in/join?key=1",
      embed_url: null,
      ...webinar
    }
  };
}

function fakeDeps(now = Date.parse(START) - 3_600_000) {
  return {
    create: vi.fn().mockResolvedValue({ ok: true, value: { key: "567891679", joinLink: "https://join", startLink: "https://start", embedUrl: "https://embed" } }),
    find: vi.fn().mockResolvedValue(null),
    remove: vi.fn().mockResolvedValue({ ok: true, value: null }),
    sendBatch: vi.fn().mockImplementation(async (messages: unknown[]) => messages.map((_, i) => ({ ok: true, id: `m${i}` }))),
    now: () => now,
    from: () => "PGS <webinars@example.test>"
  } satisfies HandoffDeps;
}

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://pgs.example.test"));
afterEach(() => vi.unstubAllEnvs());

describe("Zoho Meeting body", () => {
  it("writes the start in India time as Zoho expects", () => {
    expect(zohoStartTime("2026-12-30T13:53:00Z")).toBe("Dec 30, 2026 07:23 PM");
    expect(zohoStartTime("2026-12-31T18:30:00Z")).toBe("Jan 01, 2027 12:00 AM");
  });

  it("sends the presenter, minutes as milliseconds, and the teacher and course in the agenda", () => {
    const body = buildZohoMeetingSession(
      { title: "  Visa Q&A ", description: "Bring your questions.", scheduledAt: "2026-12-30T13:53:00Z", durationMins: 45, creatorName: "Asha Teacher", courseTitle: null, presenterZuid: null },
      "53758790"
    );
    expect(body.session).toEqual({
      topic: "Visa Q&A",
      agenda: "Bring your questions.\n\nPresented by Asha Teacher",
      presenter: "53758790",
      startTime: "Dec 30, 2026 07:23 PM",
      duration: 2_700_000,
      timezone: "Asia/Kolkata"
    });
  });
});

describe("meeting jobs", () => {
  it("creates an approved webinar on Zoho with the teacher as presenter and returns its links", async () => {
    const deps = fakeDeps();
    await expect(handleHandoffJob(job({}, { presenter_zuid: "777" }), deps)).resolves.toEqual({
      outcome: "sent",
      zoho: { provider: "zoho_meeting", key: "567891679", join_link: "https://join", start_link: "https://start", embed_url: "https://embed" }
    });
    expect(deps.create.mock.calls[0]?.[0]).toMatchObject({ presenterZuid: "777", durationMins: 60 });
    expect(deps.find).not.toHaveBeenCalled();
  });

  it("on a retry adopts the meeting the first try made instead of making two", async () => {
    const deps = fakeDeps();
    deps.find.mockResolvedValue({ key: "111", joinLink: null, startLink: null, embedUrl: null });
    await expect(handleHandoffJob(job({ attempts: 2 }), deps)).resolves.toMatchObject({ outcome: "sent", zoho: { key: "111" } });
    expect(deps.create).not.toHaveBeenCalled();
  });

  it("asks for a retry with Zoho's words when the create fails", async () => {
    const deps = fakeDeps();
    deps.create.mockResolvedValue({ ok: false, error: "Create meeting: INVALID_OAUTHTOKEN 2000 (HTTP 400)" });
    await expect(handleHandoffJob(job(), deps)).resolves.toEqual({ outcome: "retry", error: "Create meeting: INVALID_OAUTHTOKEN 2000 (HTTP 400)" });
  });

  it("skips a create when the webinar was cancelled before it reached Zoho", async () => {
    const deps = fakeDeps();
    await expect(handleHandoffJob(job({}, { status: "cancelled" }), deps)).resolves.toMatchObject({ outcome: "skipped" });
    expect(deps.create).not.toHaveBeenCalled();
  });

  it("deletes on cancel, waits while the create is still running, skips when it never reached Zoho", async () => {
    const deps = fakeDeps();
    await expect(handleHandoffJob(job({ action: "cancel" }, { status: "cancelled", zoho_key: "567" }), deps)).resolves.toEqual({ outcome: "sent" });
    expect(deps.remove).toHaveBeenCalledWith("567");
    await expect(handleHandoffJob(job({ action: "cancel", create_status: "processing" }, { status: "cancelled" }), deps)).resolves.toMatchObject({ outcome: "retry" });
    await expect(handleHandoffJob(job({ action: "cancel", create_status: "disabled" }, { status: "cancelled" }), deps)).resolves.toMatchObject({ outcome: "skipped" });
  });
});

describe("email jobs", () => {
  const people = [
    { email: "asha@example.test", name: "Asha", role: "teacher" as const },
    { email: "ravi@example.test", name: "Ravi", role: "student" as const },
    { email: "mina@example.test", name: "Mina", role: "student" as const }
  ];

  it("sends one email per recipient in one batch and reports who got it", async () => {
    const deps = fakeDeps();
    await expect(handleHandoffJob(job({ action: "mail_1h", recipients: people }), deps)).resolves.toEqual({
      outcome: "sent",
      sent: ["asha@example.test", "ravi@example.test", "mina@example.test"]
    });
    const batch = deps.sendBatch.mock.calls[0]?.[0] as Array<{ to: string[]; subject: string; text: string }>;
    expect(batch).toHaveLength(3);
    expect(batch[0]?.text).toContain("https://meeting.zoho.in/meeting-start?key=1"); // the teacher starts it
    expect(batch[1]?.text).toContain(webinarJoinUrl("11111111-1111-4111-8111-111111111111")); // learners join through PGS
    expect(batch[1]?.text).not.toContain("meeting.zoho");
  });

  it("retries with who already got it, so a retry sends only to the rest", async () => {
    const deps = fakeDeps();
    deps.sendBatch.mockResolvedValue([{ ok: true, id: "a" }, { ok: false, error: "rate limited" }, { ok: true, id: "c" }]);
    await expect(handleHandoffJob(job({ action: "mail_24h", recipients: people }), deps)).resolves.toEqual({
      outcome: "retry",
      error: "1 of 3 not sent. student: rate limited",
      sent: ["asha@example.test", "mina@example.test"]
    });
  });

  it("does not send a reminder after the start, nor anything but the cancellation for a cancelled webinar", async () => {
    const late = fakeDeps(Date.parse(START) + 60_000);
    await expect(handleHandoffJob(job({ action: "mail_5m", recipients: people }), late)).resolves.toMatchObject({ outcome: "skipped" });
    const deps = fakeDeps();
    await expect(handleHandoffJob(job({ action: "mail_registered", recipients: people }, { status: "cancelled" }), deps)).resolves.toMatchObject({ outcome: "skipped" });
    await expect(handleHandoffJob(job({ action: "mail_cancelled", recipients: people }, { status: "cancelled" }), deps)).resolves.toMatchObject({ outcome: "sent" });
    expect(late.sendBatch).not.toHaveBeenCalled();
  });

  it("waits for a sender address instead of failing silently", async () => {
    const deps = { ...fakeDeps(), from: () => "" };
    await expect(handleHandoffJob(job({ action: "mail_created", recipients: people }), deps)).resolves.toMatchObject({ outcome: "retry" });
  });
});

describe("email wording", () => {
  const w = { id: "w1", title: "Visa Q&A", scheduled_at: START, duration_mins: 60, creator_name: "Asha", course_title: null, cancel_reason: "Teacher is ill", start_link: "https://start" };

  it("says the time in India time", () => {
    expect(webinarWhen(START)).toMatch(/30 Dec 2026.*7:23\s?pm IST/i);
  });

  it("gives the teacher the start link and admins and learners never get it", () => {
    expect(buildWebinarMail("mail_created", w, { email: "t@x", name: "Asha", role: "teacher" }).text).toContain("https://start");
    expect(buildWebinarMail("mail_created", w, { email: "a@x", name: "Admin", role: "admin" }).text).not.toContain("https://start");
    expect(buildWebinarMail("mail_registered", w, { email: "s@x", name: "Ravi", role: "student" }).text).not.toContain("https://start");
  });

  it("tells everyone why it was cancelled and escapes what people typed", () => {
    const mail = buildWebinarMail("mail_cancelled", { ...w, title: "<b>Q&A</b>" }, { email: "s@x", name: "Ravi", role: "student" });
    expect(mail.subject).toBe("Cancelled: <b>Q&A</b>");
    expect(mail.text).toContain("Reason: Teacher is ill");
    expect(mail.html).toContain("&lt;b&gt;Q&amp;A&lt;/b&gt;");
  });
});

describe("card wording", () => {
  it("offers Retry only when the handoff gave up", () => {
    expect(webinarZohoState({ status: "pending_approval", handoff: null }).text).toBe("Set up on Zoho Meeting once approved");
    expect(webinarZohoState({ status: "scheduled", handoff: { action: "create", status: "sent", attempts: 1, error: null, at: null } })).toMatchObject({ text: "On Zoho Meeting", failed: false });
    expect(webinarZohoState({ status: "scheduled", handoff: { action: "create", status: "pending", attempts: 2, error: "HTTP 500", at: null } }).text).toBe("Sending to Zoho… (retrying: HTTP 500)");
    expect(webinarZohoState({ status: "scheduled", handoff: { action: "create", status: "failed", attempts: 6, error: "HTTP 500", at: null } })).toMatchObject({ failed: true });
    expect(webinarZohoState({ status: "cancelled", handoff: { action: "cancel", status: "failed", attempts: 6, error: "x", at: null } })).toMatchObject({ failed: true });
  });
});

describe("Zoho Meeting credentials", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.ZOHO_CLIENT_ID = "shared-id";
    process.env.ZOHO_CLIENT_SECRET = "shared-secret";
    process.env.ZOHO_WEBINAR_REFRESH_TOKEN = "meeting-refresh";
    process.env.ZOHO_CRM_REFRESH_TOKEN = "crm-refresh";
    process.env.ZOHO_MEETING_ENABLED = "true";
    delete process.env.ZOHO_MEETING_ZSOID;
    vi.resetModules();
  });
  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });

  it("uses the client shared with Zoho CRM and Meeting's own refresh token", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ userDetails: { zsoid: 111, zuid: 222 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ session: { meetingKey: 333, joinLink: "https://join", startLink: "https://start", meetingEmbedUrl: "https://embed" } }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const zoho = await import("@/lib/integrations/zoho-meeting");
    expect(zoho.isZohoMeetingEnabled()).toBe(true);
    const made = await zoho.createZohoMeeting({ title: "T", description: null, scheduledAt: "2026-12-30T13:53:00Z", durationMins: 60, creatorName: null, courseTitle: null, presenterZuid: null });
    expect(made).toEqual({ ok: true, value: { key: "333", joinLink: "https://join", startLink: "https://start", embedUrl: "https://embed" } });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://accounts.zoho.in/oauth/v2/token");
    const token = fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(token.get("client_id")).toBe("shared-id");
    expect(token.get("refresh_token")).toBe("meeting-refresh");
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe("https://meeting.zoho.in/api/v2/111/sessions.json");
  });

  it("is off without ZOHO_WEBINAR_REFRESH_TOKEN, even with the CRM token set", async () => {
    delete process.env.ZOHO_WEBINAR_REFRESH_TOKEN;
    const zoho = await import("@/lib/integrations/zoho-meeting");
    expect(zoho.isZohoMeetingEnabled()).toBe(false);
  });
});

describe("instant webinars and opening the meeting", () => {
  it("only redirects to Zoho Meeting addresses", async () => {
    const { isZohoMeetingLink } = await import("@/features/lms/lms-webinar-api");
    expect(isZohoMeetingLink("https://meet.zoho.in/divp-xti-bow")).toBe(true);
    expect(isZohoMeetingLink("https://meeting.zoho.com/meeting/start?key=1")).toBe(true);
    expect(isZohoMeetingLink("http://meet.zoho.in/x")).toBe(false);
    expect(isZohoMeetingLink("https://zoho.in.evil.example/x")).toBe(false);
    expect(isZohoMeetingLink("https://evilzoho.in/x")).toBe(false);
    expect(isZohoMeetingLink(null)).toBe(false);
  });

  it("sends no time for a webinar that starts when approved", async () => {
    const { webinarArgs } = await import("@/features/lms/lms-webinar-api");
    expect(webinarArgs({ title: "Now", instant: true, duration_mins: 30, max_seats: 10 }).p_at).toBeNull();
    expect(webinarArgs({ title: "Later", scheduled_at: "2026-12-30T19:00:00+05:30", duration_mins: 30, max_seats: 10 }).p_at).toBe("2026-12-30T13:30:00.000Z");
    expect(() => webinarArgs({ title: "No time", duration_mins: 30, max_seats: 10 })).toThrow("Pick a date and time.");
  });
});

describe("waiting-for-approval email", () => {
  const env = { ...process.env };
  beforeEach(() => { process.env.NEXT_PUBLIC_SITE_URL = "https://pgs.example"; });
  afterEach(() => { process.env = { ...env }; });
  const pending = {
    id: "w1", title: "Visa Q&A", scheduled_at: "2026-12-30T13:30:00Z", duration_mins: 45, creator_name: "Asha Teacher",
    course_title: null, cancel_reason: null, start_link: "https://meeting.zoho.in/start"
  };

  it("asks the admin to review it, without any Zoho link", () => {
    const mail = buildWebinarMail("mail_submitted", pending, { email: "m@x.io", name: "Meera", role: "admin" });
    expect(mail.subject).toBe("Waiting for approval: Visa Q&A");
    expect(mail.text).toContain('Asha Teacher sent "Visa Q&A" for approval.');
    expect(mail.text).toContain("Review it: https://pgs.example/ops/lms/admin/webinars?view=waiting");
    expect(mail.text).not.toContain("zoho");
  });

  it("says an instant webinar starts when approved, not a placeholder time", () => {
    const mail = buildWebinarMail("mail_submitted", { ...pending, starts_on_approval: true }, { email: "m@x.io", name: "Meera", role: "admin" });
    expect(mail.text).toContain("When: as soon as it's approved · 45 min");
    expect(mail.text).not.toContain("Wed, 30 Dec");
  });

  it("is skipped once the webinar is decided", async () => {
    const sendBatch = vi.fn();
    const job = {
      job_id: 1, action: "mail_submitted" as const, attempts: 1, create_status: null,
      recipients: [{ email: "m@x.io", name: "Meera", role: "admin" as const }],
      webinar: { ...pending, description: null, status: "scheduled", creator_email: null, presenter_zuid: null, zoho_key: null, join_link: null, embed_url: null }
    };
    const deps = { create: vi.fn(), find: vi.fn(), remove: vi.fn(), sendBatch, now: () => Date.now(), from: () => "PGS <w@x.io>" };
    await expect(handleHandoffJob(job, deps as unknown as HandoffDeps)).resolves.toEqual({ outcome: "skipped", error: "Already decided or withdrawn." });
    expect(sendBatch).not.toHaveBeenCalled();
    const waiting = await handleHandoffJob({ ...job, webinar: { ...job.webinar, status: "pending_approval" } }, { ...deps, sendBatch: vi.fn().mockResolvedValue([{ ok: true }]) } as unknown as HandoffDeps);
    expect(waiting).toEqual({ outcome: "sent", sent: ["m@x.io"] });
  });
});
