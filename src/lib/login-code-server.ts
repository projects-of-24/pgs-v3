import "server-only";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { safeNext, safeStudentNext } from "@/lib/auth";
import { escapeHtml, sendResendEmail } from "@/lib/integrations/resend-mail";
import { readJsonObject } from "@/lib/http";
import { CODE_LENGTH, CODE_TRIES, CODE_WAIT_SECONDS, maskEmail, type LoginSurface } from "@/lib/login-code-rules";
import { consumeRateLimit, logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient, rememberSession } from "@/lib/supabase/server";
import { normalizeStaffRoleKey, type StaffRoleKey } from "@/lib/staff-auth";

/**
 * Sign-in codes, the same steps as OAS (owner, 17 Dec 2026). Table: public.login_codes
 * (migration 20261231100000_login_codes.sql).
 *
 *   Sign in:  email + password → code by email → right code → signed in
 *   Sign up:  (students only) email + password → code → right code → email confirmed, signed in → /singup
 *   Forgot:   email → code → right code → new password → signed in
 *   Change:   (signed in, from My profile) old password + new password twice → code → right code → changed;
 *             or "Forgot it? Reset by email instead": code + new password twice → changed. Other devices are
 *             signed out, this one stays signed in.
 *
 * Doors (surface): student (/login popup), guardian (/login?surface=guardian), studio (/studio/login, staff),
 * workspace (/workspace/login, staff). Staff accounts never sign in at the student door, students never at
 * a staff door.
 *
 * Rules: 6 digits, works 10 minutes and once, 5 wrong tries, a new code after 60 seconds, 5 codes per request.
 * The database keeps only hashes. The browser that asked holds a secret in an httpOnly cookie, so a code
 * works only in that browser. Supabase refuses a session from a password alone (login_access_token_hook):
 * the session is started here, from a magic link token, once the code is right.
 */

const CODE_MINUTES = 10;
const CODE_SENDS = 5;
const COOKIE = "pgs_login_code";
const COOKIE_PATH = "/api/auth/code";
const NOT_AVAILABLE = "Sign in is not available right now. Please try again later.";
const WRONG = "Invalid email or password.";

type Purpose = "signin" | "signup" | "reset" | "change";
type CodeRow = {
  id: string; purpose: Purpose; surface: LoginSurface; email: string; user_id: string | null; code_hash: string;
  browser_hash: string; next_path: string | null; attempts: number; sends: number; expires_at: string;
  last_sent_at: string; verified_at: string | null; used_at: string | null;
};

export class LoginError extends Error {
  constructor(message: string, readonly status: number, readonly extra: Record<string, unknown> = {}) { super(message); }
}

function secret(): string {
  const value = process.env.LOGIN_CODE_SECRET?.trim() || process.env.RATE_LIMIT_HASH_SECRET?.trim();
  if (!value) throw new LoginError(NOT_AVAILABLE, 503);
  return value;
}
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const codeHash = (id: string, code: string) => createHmac("sha256", secret()).update(`${id}|${code}`).digest("hex");
function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}
const newCode = () => String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");

function surfaceOf(value: unknown): LoginSurface {
  return value === "studio" || value === "workspace" || value === "guardian" ? value : "student";
}
function emailOf(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) throw new LoginError("Enter a valid email address.", 400, { field: "email" });
  return email;
}
function newPasswordOf(value: unknown): string {
  const password = typeof value === "string" ? value : "";
  if (password.length < 8 || password.length > 72) throw new LoginError("Use a password between 8 and 72 characters.", 400, { field: "password" });
  return password;
}
/** Change password (canvas "Change password", OAS rule): at least 10 characters, typed twice. */
const CHANGE_MIN = 10;
function changedPasswordOf(body: Record<string, unknown>): string {
  const password = typeof body.password === "string" ? body.password : "";
  const again = typeof body.cpassword === "string" ? body.cpassword : "";
  if (password.length < CHANGE_MIN || password.length > 72) {
    throw new LoginError(`Use a password between ${CHANGE_MIN} and 72 characters.`, 400, { field: "password" });
  }
  if (password !== again) throw new LoginError("The two new passwords do not match.", 400, { field: "cpassword" });
  return password;
}
/** Legacy links send ?redirect=purplepremiumhome%3F… without the leading slash. */
function nextOf(surface: LoginSurface, value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  const path = raw && !raw.startsWith("/") && !raw.includes(":") ? `/${raw}` : raw;
  // Staff always start on their dashboard after signing in (owner, 17 Dec 2026), whatever page sent them here.
  if (surface === "studio") return "/ops";
  if (surface === "workspace") return "/workspace";
  if (surface === "guardian") return safeNext(path, "/portal");
  return safeStudentNext(path);
}

/** The staff roles of an account: only an active staff profile counts, and only roles not revoked. */
async function staffRolesOf(userId: string): Promise<Set<StaffRoleKey>> {
  const admin = createSupabaseAdminClient();
  const { data: profile, error } = await admin.from("staff_profiles").select("status").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  const roles = new Set<StaffRoleKey>();
  if (profile?.status !== "active") return roles;
  const { data: assignments, error: roleError } = await admin
    .from("staff_role_assignments")
    .select("staff_roles(key)")
    .eq("staff_user_id", userId)
    .is("revoked_at", null);
  if (roleError) throw roleError;
  for (const row of (assignments ?? []) as Array<{ staff_roles: { key: string } | Array<{ key: string }> | null }>) {
    const list = Array.isArray(row.staff_roles) ? row.staff_roles : row.staff_roles ? [row.staff_roles] : [];
    for (const role of list) {
      const key = normalizeStaffRoleKey(role.key);
      if (key) roles.add(key);
    }
  }
  return roles;
}

const ADMIN_ROLES: StaffRoleKey[] = ["super_admin", "admin", "read_only_staff"];

/**
 * Who may use each door (checked before a code is sent and again when it is entered):
 *   student   – anyone who is not staff;
 *   workspace – Mentor sign in: staff with the mentor role;
 *   studio    – Admin sign in: staff with the super admin, admin or read-only role;
 *   guardian  – the guardian portal decides.
 */
async function doorAllows(surface: LoginSurface, userId: string): Promise<string | null> {
  if (surface === "guardian") return null;
  const roles = await staffRolesOf(userId);
  if (surface === "student") return roles.size ? "This account can't sign in here. Staff sign in at the staff sign-in page." : null;
  if (!roles.size) return `Students are not allowed to sign in to ${surface === "studio" ? "the Admin panel" : "the Mentor Workspace"}. Use the student login.`;
  if (surface === "workspace") return roles.has("mentor") ? null : "This account is not a mentor account. Sign in at the Admin panel instead.";
  return ADMIN_ROLES.some((role) => roles.has(role)) ? null : "This account is a mentor account. Sign in at the Mentor Workspace instead.";
}

async function limited(request: Request, scope: "auth.login" | "auth.register" | "auth.recovery" | "auth.password", email: string) {
  const limit = await consumeRateLimit(request, scope, email);
  if (!limit.allowed) {
    throw new LoginError(limit.configured ? "Too many tries. Please wait a few minutes and try again." : NOT_AVAILABLE, limit.configured ? 429 : 503);
  }
}

// ── the email ─────────────────────────────────────────────────────────────
const SUBJECT: Record<Purpose, string> = { signin: "sign-in code", signup: "sign-up code", reset: "password reset code", change: "password change code" };
const IGNORE: Record<Purpose, string> = {
  signin: "If you didn't ask for this code, you can ignore this email. Nobody can use it without your password.",
  signup: "If you didn't try to create a PGS account, you can ignore this email. No account is made without this code.",
  reset: "If you didn't ask to reset your password, you can ignore this email. Your password stays the same.",
  change: "If you didn't ask to change your password, you can ignore this email and your password stays the same. Then change it from My profile, as someone may know it."
};

/**
 * The code email, in the OAS layout (owner, 17 Dec 2026): a white card on grey, the brand, "Your code is:", the code
 * in large spaced digits, how long it works, and a small line for someone who did not ask. The subject carries no
 * code, so it never shows on a lock screen.
 */
export function codeEmail(purpose: Purpose, code: string): { subject: string; html: string; text: string } {
  const subject = `Your PGS ${SUBJECT[purpose]}`;
  const works = `It works for ${CODE_MINUTES} minutes. Never share it with anyone, including PGS staff or mentors.`;
  const ignore = IGNORE[purpose];
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f1f1f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f1f4;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #dcdce4;border-radius:6px">
<tr><td style="padding:28px 28px 24px;font-family:Roboto,Arial,sans-serif;color:#150035;font-size:16px;line-height:1.5">
<p style="margin:0 0 20px;font-size:20px;font-weight:700;color:#7a2ee0">PGS</p>
<p style="margin:0 0 8px">Your code is:</p>
<p style="margin:0 0 16px;font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#150035">${escapeHtml(code)}</p>
<p style="margin:0 0 28px">${escapeHtml(works)}</p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#4d4756">${escapeHtml(ignore)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
  const text = `PGS\n\nYour code is: ${code}\n\n${works}\n\n${ignore}`;
  return { subject, html, text };
}

async function mailCode(email: string, purpose: Purpose, code: string): Promise<boolean> {
  // Local testing only: the code goes to the dev server's log, never an email. Ignored in production.
  if (process.env.NODE_ENV !== "production" && process.env.LOGIN_CODE_DEV_CONSOLE === "on") {
    console.info(`[login code] ${purpose} ${maskEmail(email)}: ${code}`);
    return true;
  }
  const from = process.env.LOGIN_CODE_FROM?.trim() || process.env.RESEND_FROM?.trim();
  if (!from) {
    logServerError("login_code_not_configured", new Error("LOGIN_CODE_FROM or RESEND_FROM is missing."));
    return false;
  }
  const { subject, html, text } = codeEmail(purpose, code);
  const sent = await sendResendEmail({ from, to: [email], subject, html, text });
  if (!sent.ok) logServerError("login_code_email_failed", new Error(sent.error), { purpose });
  return sent.ok;
}

// ── a code request ────────────────────────────────────────────────────────
type Started = { email: string; resendIn: number; purpose: Purpose };

async function createCode(input: { purpose: Purpose; surface: LoginSurface; email: string; userId: string | null; next: string | null }): Promise<Started> {
  const browser = randomBytes(32).toString("base64url");
  const code = newCode();
  const admin = createSupabaseAdminClient();
  const id = crypto.randomUUID();
  const { error } = await admin.from("login_codes").insert({
    id,
    purpose: input.purpose,
    surface: input.surface,
    email: input.email,
    user_id: input.userId,
    code_hash: codeHash(id, code),
    browser_hash: sha256(browser),
    next_path: input.next,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString()
  });
  if (error) throw error;
  // Old rows go after a day; nothing reads them.
  await admin.from("login_codes").delete().lt("created_at", new Date(Date.now() - 86_400_000).toISOString());
  // A forgot-password request for an unknown email gets the same screen and no email.
  if (input.userId && !(await mailCode(input.email, input.purpose, code))) throw new LoginError("We could not send the code. Please try again.", 503);
  (await cookies()).set(COOKIE, `${id}.${browser}`, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: COOKIE_PATH, maxAge: 30 * 60
  });
  return { email: maskEmail(input.email), resendIn: CODE_WAIT_SECONDS, purpose: input.purpose };
}

export async function startSignIn(request: Request, body: Record<string, unknown>): Promise<Started> {
  const surface = surfaceOf(body.surface);
  const email = emailOf(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || password.length > 1024) throw new LoginError(WRONG, 401);
  await limited(request, "auth.login", email);
  const { data: userId, error } = await createSupabaseAdminClient().rpc("login_password_user", { p_email: email, p_password: password });
  if (error) throw error;
  if (typeof userId !== "string") throw new LoginError(WRONG, 401);
  const refused = await doorAllows(surface, userId);
  if (refused) throw new LoginError(refused, 403);
  return createCode({ purpose: "signin", surface, email, userId, next: nextOf(surface, body.redirect) });
}

export async function startSignUp(request: Request, body: Record<string, unknown>): Promise<Started> {
  const email = emailOf(body.email);
  const password = newPasswordOf(body.password);
  await limited(request, "auth.register", email);
  const admin = createSupabaseAdminClient();
  const { data: found, error } = await admin.rpc("login_account", { p_email: email });
  if (error) throw error;
  const account = (found as Array<{ user_id: string; confirmed: boolean }> | null)?.[0];
  let userId: string;
  if (account?.confirmed) {
    throw new LoginError("This email is already registered. Please log in instead.", 409, { field: "email" });
  } else if (account) {
    // Signed up before but never entered the code: the newest password counts.
    const { error: update } = await admin.auth.admin.updateUserById(account.user_id, { password });
    if (update) throw update;
    userId = account.user_id;
  } else {
    const { data, error: create } = await admin.auth.admin.createUser({ email, password, email_confirm: false, user_metadata: { pgs_context: "student" } });
    if (create || !data.user) throw create ?? new Error("createUser returned no user.");
    userId = data.user.id;
  }
  return createCode({ purpose: "signup", surface: "student", email, userId, next: "/singup" });
}

export async function startReset(request: Request, body: Record<string, unknown>): Promise<Started> {
  const surface = surfaceOf(body.surface);
  const email = emailOf(body.email);
  await limited(request, "auth.recovery", email);
  const { data: found, error } = await createSupabaseAdminClient().rpc("login_account", { p_email: email });
  if (error) throw error;
  const account = (found as Array<{ user_id: string; confirmed: boolean }> | null)?.[0];
  // Wrong door or no account: same answer, no email (nobody learns which emails have accounts).
  const userId = account && !(await doorAllows(surface, account.user_id)) ? account.user_id : null;
  return createCode({ purpose: "reset", surface, email, userId, next: nextOf(surface, body.redirect) });
}

/** The signed-in person (Change password is only from My profile). */
async function signedInUser(): Promise<{ id: string; email: string }> {
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  const user = data.user;
  if (!user?.email) throw new LoginError("Please log in again.", 401, { restart: true });
  return { id: user.id, email: user.email.toLowerCase() };
}

/** True when this is the account's password now. */
async function isPasswordOf(user: { id: string; email: string }, password: string): Promise<boolean> {
  if (!password || password.length > 1024) return false;
  const { data, error } = await createSupabaseAdminClient().rpc("login_password_user", { p_email: user.email, p_password: password });
  if (error) throw error;
  return data === user.id;
}

/**
 * Change password, step 1 (mode "change"). With the old password: old + new twice are checked, then a code is
 * emailed. how: "email" (Forgot it? Reset by email instead): the code alone; the new password comes with it.
 */
export async function startChange(request: Request, body: Record<string, unknown>): Promise<Started> {
  const user = await signedInUser();
  await limited(request, "auth.password", user.id);
  if (body.how !== "email") {
    const old = typeof body.old_password === "string" ? body.old_password : "";
    const password = changedPasswordOf(body);
    if (!(await isPasswordOf(user, old))) throw new LoginError("Your old password is not right.", 401, { field: "old_password" });
    if (password === old) throw new LoginError("Choose a new password that is different from the old one.", 400, { field: "password" });
  }
  return createCode({ purpose: "change", surface: surfaceOf(body.surface), email: user.email, userId: user.id, next: null });
}

// ── the browser's open request ────────────────────────────────────────────
async function openCode(): Promise<CodeRow> {
  const value = (await cookies()).get(COOKIE)?.value ?? "";
  const [id, browser] = value.split(".");
  const gone = new LoginError("This code has expired. Please start again.", 410, { restart: true });
  if (!id || !browser || !/^[0-9a-f-]{36}$/.test(id)) throw gone;
  const { data, error } = await createSupabaseAdminClient().from("login_codes").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  const row = data as CodeRow | null;
  if (!row || row.used_at || !sameHash(row.browser_hash, sha256(browser))) throw gone;
  return row;
}

export async function resendCode(): Promise<Started> {
  const row = await openCode();
  const wait = Math.ceil((new Date(row.last_sent_at).getTime() + CODE_WAIT_SECONDS * 1000 - Date.now()) / 1000);
  if (wait > 0) throw new LoginError(`You can ask for a new code in ${wait} seconds.`, 429, { resendIn: wait });
  if (row.sends >= CODE_SENDS) throw new LoginError("Too many codes. Please start again.", 429, { restart: true });
  const code = newCode();
  const { error } = await createSupabaseAdminClient().from("login_codes").update({
    code_hash: codeHash(row.id, code), attempts: 0, sends: row.sends + 1, verified_at: null,
    last_sent_at: new Date().toISOString(), expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString()
  }).eq("id", row.id);
  if (error) throw error;
  if (row.user_id && !(await mailCode(row.email, row.purpose, code))) throw new LoginError("We could not send the code. Please try again.", 503);
  return { email: maskEmail(row.email), resendIn: CODE_WAIT_SECONDS, purpose: row.purpose };
}

/** Starts the session in this browser (cookies) once the code is right. */
async function signInAs(email: string, remember: boolean) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) throw error ?? new Error("generateLink returned no token.");
  await rememberSession(remember);
  const supabase = await createSupabaseServerClient({ sessionOnly: !remember });
  const { error: verify } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verify) throw verify;
}

async function finish(row: CodeRow, remember: boolean): Promise<{ ok: true; redirect: string }> {
  const admin = createSupabaseAdminClient();
  const { data: used, error } = await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null).select("id");
  if (error) throw error;
  if (!used?.length) throw new LoginError("This code has already been used. Please start again.", 410, { restart: true });
  if (!row.user_id) throw new LoginError("That code is not right.", 400);
  // The door is checked again: a role may have changed in the last minutes.
  const refused = await doorAllows(row.surface, row.user_id);
  if (refused) throw new LoginError(refused, 403);
  await signInAs(row.email, remember);
  (await cookies()).delete({ name: COOKIE, path: COOKIE_PATH });
  return { ok: true, redirect: row.next_path ?? nextOf(row.surface, null) };
}

export type Verified = { ok: true; redirect: string } | { ok: true; newPassword: true } | { ok: true; changed: true };

/** Change password, last step: the code was right. Other devices are signed out; this one stays signed in. */
async function changePassword(row: CodeRow, user: { id: string; email: string }, password: string): Promise<{ ok: true; changed: true }> {
  const admin = createSupabaseAdminClient();
  const { data: used, error } = await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null).select("id");
  if (error) throw error;
  if (!used?.length) throw new LoginError("This code has already been used. Please start again.", 410, { restart: true });
  const { error: update } = await admin.auth.admin.updateUserById(user.id, { password });
  if (update) throw update;
  await (await createSupabaseServerClient()).auth.signOut({ scope: "others" });
  (await cookies()).delete({ name: COOKIE, path: COOKIE_PATH });
  return { ok: true, changed: true };
}

export async function verifyCode(body: Record<string, unknown>): Promise<Verified> {
  const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
  if (code.length !== CODE_LENGTH) throw new LoginError(`Enter all ${CODE_LENGTH} digits.`, 400);
  const row = await openCode();
  // Change password: the new password comes with the code; check it before the code (no try is used up).
  let changeTo: { password: string; user: { id: string; email: string } } | null = null;
  if (row.purpose === "change") {
    const user = await signedInUser();
    if (user.id !== row.user_id) throw new LoginError("Please log in again.", 401, { restart: true });
    changeTo = { password: changedPasswordOf(body), user };
    // Same as now: said on the screen they are on (Reset password keeps its code), not after the code is used up.
    if (await isPasswordOf(user, changeTo.password)) {
      throw new LoginError("Choose a new password that is different from the old one.", 400, { field: "password" });
    }
  }
  if (row.purpose === "reset" && row.verified_at) return { ok: true, newPassword: true };
  if (new Date(row.expires_at).getTime() < Date.now()) throw new LoginError("This code has expired. Ask for a new code.", 410, { expired: true });
  if (row.attempts >= CODE_TRIES) throw new LoginError("Too many wrong tries. Ask for a new code.", 429, { expired: true });
  const admin = createSupabaseAdminClient();
  if (!row.user_id || !sameHash(row.code_hash, codeHash(row.id, code))) {
    const attempts = row.attempts + 1;
    await admin.from("login_codes").update({ attempts }).eq("id", row.id);
    const left = CODE_TRIES - attempts;
    throw new LoginError(left > 0 ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong tries. Ask for a new code.", 400, { wrong: true, expired: left <= 0 });
  }
  if (row.purpose === "reset") {
    const { error } = await admin.from("login_codes").update({ verified_at: new Date().toISOString() }).eq("id", row.id);
    if (error) throw error;
    return { ok: true, newPassword: true };
  }
  if (changeTo) return changePassword(row, changeTo.user, changeTo.password);
  if (row.purpose === "signup") {
    const { error } = await admin.auth.admin.updateUserById(row.user_id, { email_confirm: true });
    if (error) throw error;
  }
  return finish(row, body.remember === true);
}

/** Forgot password, last step: the code was right; set the new password and sign in. */
export async function setNewPassword(body: Record<string, unknown>): Promise<{ ok: true; redirect: string }> {
  const password = newPasswordOf(body.password);
  const row = await openCode();
  if (row.purpose !== "reset" || !row.verified_at || !row.user_id) throw new LoginError("Enter the code first.", 400, { restart: true });
  if (new Date(row.verified_at).getTime() < Date.now() - CODE_MINUTES * 60_000) throw new LoginError("This code has expired. Please start again.", 410, { restart: true });
  const { error } = await createSupabaseAdminClient().auth.admin.updateUserById(row.user_id, { password });
  if (error) throw error;
  return finish(row, body.remember === true);
}

/** One wrapper for the four routes: the same JSON shape, private, never cached. */
export async function loginCodeRoute(request: Request, run: (body: Record<string, unknown>) => Promise<object>): Promise<NextResponse> {
  const headers = { "cache-control": "private, no-store" };
  try {
    let body: Record<string, unknown> = {};
    try { body = await readJsonObject(request, 4_000); } catch { throw new LoginError("Invalid request.", 400); }
    return NextResponse.json(await run(body), { headers });
  } catch (error) {
    if (error instanceof LoginError) return NextResponse.json({ message: error.message, ...error.extra }, { status: error.status, headers });
    logServerError("login_code_failed", error);
    return NextResponse.json({ message: NOT_AVAILABLE }, { status: 503, headers });
  }
}
