import { beforeEach, describe, expect, it, vi } from "vitest";

/** A tiny in-memory stand-in for Supabase: login_codes, staff_profiles and the two RPCs. */
const db = vi.hoisted(() => ({
  codes: [] as Array<Record<string, unknown>>,
  staff: new Map<string, string>(),
  roles: new Map<string, string[]>(),
  passwords: new Map<string, string>(),
  accounts: new Map<string, { user_id: string; confirmed: boolean }>(),
  cookies: new Map<string, string>(),
  mails: [] as Array<{ to: string[]; subject: string; text: string; html: string }>,
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  /** Who the browser is signed in as (Change password). */
  sessionUser: null as { id: string; email: string } | null,
  updateUserById: vi.fn(),
  createUser: vi.fn()
}));

function table(name: string) {
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  let patch: Record<string, unknown> | null = null;
  let remove = false;
  const rows = (): Array<Record<string, unknown>> => {
    if (name === "login_codes") return db.codes;
    if (name === "staff_role_assignments") {
      return [...db.roles].flatMap(([staff_user_id, keys]) => keys.map((key) => ({ staff_user_id, revoked_at: null, staff_roles: { key } })));
    }
    return [...db.staff].map(([user_id, status]) => ({ user_id, status }));
  };
  const run = () => {
    const hit = rows().filter((row) => filters.every((test) => test(row)));
    if (remove) db.codes = db.codes.filter((row) => !hit.includes(row));
    if (patch) hit.forEach((row) => Object.assign(row, patch));
    return hit;
  };
  const chain = {
    select: () => chain,
    insert: (row: Record<string, unknown>) => { db.codes.push({ attempts: 0, sends: 1, last_sent_at: new Date().toISOString(), verified_at: null, used_at: null, ...row }); return Promise.resolve({ error: null }); },
    update: (values: Record<string, unknown>) => { patch = values; return chain; },
    delete: () => { remove = true; return chain; },
    eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain; },
    is: (column: string, value: unknown) => { filters.push((row) => (row[column] ?? null) === value); return chain; },
    lt: (column: string, value: string) => { filters.push((row) => String(row[column]) < value); return chain; },
    maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
    then: (resolve: (value: { data: unknown; error: null }) => void) => resolve({ data: run(), error: null })
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    from: table,
    rpc: (fn: string, args: { p_email: string; p_password?: string }) => {
      if (fn === "login_password_user") return Promise.resolve({ data: db.passwords.get(`${args.p_email}|${args.p_password}`) ?? null, error: null });
      const account = db.accounts.get(args.p_email);
      return Promise.resolve({ data: account ? [account] : [], error: null });
    },
    auth: { admin: {
      generateLink: () => Promise.resolve({ data: { properties: { hashed_token: "token-hash" } }, error: null }),
      updateUserById: db.updateUserById.mockResolvedValue({ error: null }),
      createUser: db.createUser.mockResolvedValue({ data: { user: { id: "new-user" } }, error: null })
    } }
  })
}));
vi.mock("@/lib/supabase/server", () => ({
  rememberSession: async () => undefined,
  createSupabaseServerClient: async () => ({ auth: {
    verifyOtp: db.verifyOtp.mockResolvedValue({ error: null }),
    getUser: async () => ({ data: { user: db.sessionUser }, error: null }),
    signOut: db.signOut.mockResolvedValue({ error: null })
  } })
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (db.cookies.has(name) ? { value: db.cookies.get(name) } : undefined),
    set: (name: string, value: string) => { db.cookies.set(name, value); },
    delete: ({ name }: { name: string }) => { db.cookies.delete(name); }
  })
}));
vi.mock("@/lib/server-security", () => ({ consumeRateLimit: vi.fn().mockResolvedValue({ allowed: true, configured: true }), logServerError: vi.fn() }));
vi.mock("@/lib/integrations/resend-mail", () => ({
  escapeHtml: (value: string) => value,
  sendResendEmail: vi.fn(async (message: { to: string[]; subject: string; text: string; html: string }) => { db.mails.push(message); return { ok: true, id: "mail" }; })
}));

import { loginCodeRoute, resendCode, startChange, startReset, startSignIn, startSignUp, verifyCode } from "./login-code-server";

const request = () => new Request("http://localhost/api/auth/code/start", { method: "POST" });
const lastCode = () => db.mails.at(-1)?.text.match(/Your code is: (\d{6})/)?.[1] ?? "";
async function failure(run: () => Promise<unknown>) {
  const response = await loginCodeRoute(new Request("http://localhost/api/auth/code/start", { method: "POST", body: "{}" }), () => run() as Promise<object>);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

beforeEach(() => {
  db.codes = [];
  db.staff.clear();
  db.roles.clear();
  db.passwords.clear();
  db.accounts.clear();
  db.cookies.clear();
  db.mails = [];
  db.sessionUser = null;
  vi.clearAllMocks();
  vi.stubEnv("LOGIN_CODE_SECRET", "test-secret");
  vi.stubEnv("RESEND_FROM", "PGS <no-reply@example.test>");
  vi.stubEnv("LOGIN_CODE_DEV_CONSOLE", "");
  db.passwords.set("student@example.test|right", "student-1");
  db.passwords.set("staff@example.test|right", "staff-1");
  db.staff.set("staff-1", "active");
  db.roles.set("staff-1", ["super_admin", "mentor"]);
  db.passwords.set("admin@example.test|right", "admin-1");
  db.staff.set("admin-1", "active");
  db.roles.set("admin-1", ["super_admin"]);
  db.passwords.set("mentor@example.test|right", "mentor-1");
  db.staff.set("mentor-1", "active");
  db.roles.set("mentor-1", ["mentor"]);
});

describe("sign in", () => {
  it("a wrong password sends no code", async () => {
    const result = await failure(() => startSignIn(request(), { surface: "student", email: "student@example.test", password: "wrong" }));
    expect(result).toEqual({ status: 401, body: { message: "Invalid email or password." } });
    expect(db.mails).toHaveLength(0);
  });

  it("emails a 6-digit code, keeps only its hash, and signs in with it once", async () => {
    const started = await startSignIn(request(), { surface: "student", email: "Student@Example.test", password: "right", redirect: "purplepremiumhome?openPremium=1" });
    expect(started).toMatchObject({ resendIn: 60, purpose: "signin" });
    const code = lastCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(db.codes)).not.toContain(code);
    // The OAS-style email: the code inside, never in the subject (lock screens).
    expect(db.mails[0]).toMatchObject({ subject: "Your PGS sign-in code" });
    expect(db.mails[0]!.html).toContain(code);
    expect(await verifyCode({ code })).toEqual({ ok: true, redirect: "/purplepremiumhome?openPremium=1" });
    expect(db.verifyOtp).toHaveBeenCalledWith({ type: "magiclink", token_hash: "token-hash" });
    expect((await failure(() => verifyCode({ code }))).status).toBe(410);
  });

  it("counts wrong codes down and stops after five", async () => {
    await startSignIn(request(), { surface: "student", email: "student@example.test", password: "right" });
    const wrong = lastCode() === "000000" ? "111111" : "000000";
    const first = await failure(() => verifyCode({ code: wrong }));
    expect(first.body.message).toBe("That code is not right. 4 tries left.");
    for (let i = 0; i < 4; i += 1) await failure(() => verifyCode({ code: wrong }));
    const blocked = await failure(() => verifyCode({ code: lastCode() }));
    expect(blocked.body).toMatchObject({ message: "Too many wrong tries. Ask for a new code.", expired: true });
  });

  it("an expired code does not work", async () => {
    await startSignIn(request(), { surface: "student", email: "student@example.test", password: "right" });
    db.codes[0]!.expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await failure(() => verifyCode({ code: lastCode() }))).body).toMatchObject({ expired: true });
  });

  it("the code works only in the browser that asked", async () => {
    await startSignIn(request(), { surface: "student", email: "student@example.test", password: "right" });
    const [id] = db.cookies.get("pgs_login_code")!.split(".");
    db.cookies.set("pgs_login_code", `${id}.someone-else`);
    expect((await failure(() => verifyCode({ code: lastCode() }))).status).toBe(410);
  });

  it("a new code only after 60 seconds", async () => {
    await startSignIn(request(), { surface: "student", email: "student@example.test", password: "right" });
    expect((await failure(() => resendCode())).status).toBe(429);
    db.codes[0]!.last_sent_at = new Date(Date.now() - 61_000).toISOString();
    const old = lastCode();
    await resendCode();
    expect(db.mails).toHaveLength(2);
    if (old !== lastCode()) expect((await failure(() => verifyCode({ code: old }))).body).toMatchObject({ wrong: true });
  });
});

describe("doors", () => {
  it("staff never sign in at the student door", async () => {
    const result = await failure(() => startSignIn(request(), { surface: "student", email: "staff@example.test", password: "right" }));
    expect(result.status).toBe(403);
    expect(db.mails).toHaveLength(0);
  });

  it("students never sign in at Studio or Workspace", async () => {
    for (const surface of ["studio", "workspace"]) {
      const result = await failure(() => startSignIn(request(), { surface, email: "student@example.test", password: "right" }));
      expect(result.body.message).toMatch(/Students are not allowed/);
    }
  });

  it("Mentor sign in is for mentors only, Admin sign in for admins only: no code for the wrong door", async () => {
    const admin = await failure(() => startSignIn(request(), { surface: "workspace", email: "admin@example.test", password: "right" }));
    expect(admin).toMatchObject({ status: 403, body: { message: "This account is not a mentor account. Sign in at the Admin panel instead." } });
    const mentor = await failure(() => startSignIn(request(), { surface: "studio", email: "mentor@example.test", password: "right" }));
    expect(mentor).toMatchObject({ status: 403, body: { message: "This account is a mentor account. Sign in at the Mentor Workspace instead." } });
    expect(db.mails).toHaveLength(0);
    await startSignIn(request(), { surface: "workspace", email: "mentor@example.test", password: "right" });
    await startSignIn(request(), { surface: "studio", email: "admin@example.test", password: "right" });
    expect(db.mails).toHaveLength(2);
  });

  it("an inactive staff profile or a revoked role is not staff", async () => {
    db.staff.set("admin-1", "disabled");
    const result = await failure(() => startSignIn(request(), { surface: "studio", email: "admin@example.test", password: "right" }));
    expect(result.body.message).toMatch(/Students are not allowed/);
  });

  it("Studio always lands on the /ops dashboard, Workspace on /workspace, students never on a staff page", async () => {
    await startSignIn(request(), { surface: "studio", email: "staff@example.test", password: "right", redirect: "/ops/leads" });
    expect(await verifyCode({ code: lastCode() })).toMatchObject({ redirect: "/ops" });
    await startSignIn(request(), { surface: "workspace", email: "staff@example.test", password: "right", redirect: "/ops" });
    expect(await verifyCode({ code: lastCode() })).toMatchObject({ redirect: "/workspace" });
    await startSignIn(request(), { surface: "student", email: "student@example.test", password: "right", redirect: "/ops/students" });
    expect(await verifyCode({ code: lastCode() })).toMatchObject({ redirect: "/student/dashboard" });
  });
});

describe("sign up and forgot password", () => {
  it("sign up makes an unconfirmed student, confirms it with the code, then opens /singup", async () => {
    await startSignUp(request(), { email: "new@example.test", password: "long-enough" });
    expect(db.createUser).toHaveBeenCalledWith({ email: "new@example.test", password: "long-enough", email_confirm: false, user_metadata: { pgs_context: "student" } });
    expect(await verifyCode({ code: lastCode() })).toEqual({ ok: true, redirect: "/singup" });
    expect(db.updateUserById).toHaveBeenCalledWith("new-user", { email_confirm: true });
  });

  it("sign up refuses an email that already has an account", async () => {
    db.accounts.set("student@example.test", { user_id: "student-1", confirmed: true });
    expect((await failure(() => startSignUp(request(), { email: "student@example.test", password: "long-enough" }))).status).toBe(409);
  });

  it("forgot password for an unknown email: the same answer, no email", async () => {
    const started = await startReset(request(), { surface: "student", email: "nobody@example.test" });
    expect(started).toMatchObject({ purpose: "reset", resendIn: 60 });
    expect(db.mails).toHaveLength(0);
    expect((await failure(() => verifyCode({ code: "123456" }))).body).toMatchObject({ wrong: true });
  });
});

describe("change password (My profile)", () => {
  const NEW = "a-new-long-pass";
  beforeEach(() => { db.sessionUser = { id: "student-1", email: "student@example.test" }; });

  it("needs a signed-in person", async () => {
    db.sessionUser = null;
    const result = await failure(() => startChange(request(), { surface: "student", old_password: "right", password: NEW, cpassword: NEW }));
    expect(result.status).toBe(401);
    expect(db.mails).toHaveLength(0);
  });

  it("checks the old password, 10 characters and the confirm box before any email", async () => {
    const wrongOld = await failure(() => startChange(request(), { surface: "student", old_password: "wrong", password: NEW, cpassword: NEW }));
    expect(wrongOld).toMatchObject({ status: 401, body: { field: "old_password" } });
    const short = await failure(() => startChange(request(), { surface: "student", old_password: "right", password: "short-pw", cpassword: "short-pw" }));
    expect(short).toMatchObject({ status: 400, body: { field: "password" } });
    const mismatch = await failure(() => startChange(request(), { surface: "student", old_password: "right", password: NEW, cpassword: `${NEW}!` }));
    expect(mismatch).toMatchObject({ status: 400, body: { field: "cpassword" } });
    expect(db.mails).toHaveLength(0);
  });

  it("emails a code; the right code changes the password and signs other devices out", async () => {
    const started = await startChange(request(), { surface: "student", old_password: "right", password: NEW, cpassword: NEW });
    expect(started).toMatchObject({ purpose: "change", resendIn: 60 });
    expect(db.mails[0]).toMatchObject({ to: ["student@example.test"], subject: "Your PGS password change code" });
    expect(await verifyCode({ code: lastCode(), password: NEW, cpassword: NEW })).toEqual({ ok: true, changed: true });
    expect(db.updateUserById).toHaveBeenCalledWith("student-1", { password: NEW });
    expect(db.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(db.verifyOtp).not.toHaveBeenCalled();
  });

  it("reset by email: no old password, the new one comes with the code", async () => {
    await startChange(request(), { surface: "studio", how: "email" });
    const mismatch = await failure(() => verifyCode({ code: lastCode(), password: NEW, cpassword: "other-password" }));
    expect(mismatch).toMatchObject({ status: 400, body: { field: "cpassword" } });
    expect(db.codes[0]).toMatchObject({ attempts: 0 });
    expect(await verifyCode({ code: lastCode(), password: NEW, cpassword: NEW })).toEqual({ ok: true, changed: true });
  });

  it("reset by email: the current password again is refused on that screen, and the code still works", async () => {
    db.passwords.set(`student@example.test|${NEW}`, "student-1");
    await startChange(request(), { surface: "student", how: "email" });
    const same = await failure(() => verifyCode({ code: lastCode(), password: NEW, cpassword: NEW }));
    expect(same).toMatchObject({ status: 400, body: { field: "password", message: "Choose a new password that is different from the old one." } });
    expect(same.body.restart).toBeUndefined();
    expect(db.codes[0]).toMatchObject({ attempts: 0, used_at: null });
    db.passwords.delete(`student@example.test|${NEW}`);
    expect(await verifyCode({ code: lastCode(), password: NEW, cpassword: NEW })).toEqual({ ok: true, changed: true });
  });

  it("someone else signed in on this browser cannot use the code", async () => {
    await startChange(request(), { surface: "student", how: "email" });
    db.sessionUser = { id: "admin-1", email: "admin@example.test" };
    const result = await failure(() => verifyCode({ code: lastCode(), password: NEW, cpassword: NEW }));
    expect(result).toMatchObject({ status: 401, body: { restart: true } });
    expect(db.updateUserById).not.toHaveBeenCalled();
  });
});
