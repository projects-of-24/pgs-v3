/**
 * LB-4 lab seed: one Premium student + one real Mentor (assigned), and a
 * fresh Loopboard for that student. Runs on local Supabase, or on ONE hosted project:
 * the separate Loopboard preview, only when its ref is named in PGS_LOOPBOARD_PREVIEW_REF
 * and LOOPBOARD_SEED_CONFIRM=I_UNDERSTAND_LAB_ONLY. Every other URL is refused.
 *
 * Usage (local Supabase running):
 *   eval "$(supabase status -o env | sed 's/^/export LOCAL_/')"
 *   NEXT_PUBLIC_SUPABASE_URL=$LOCAL_API_URL SUPABASE_SERVICE_ROLE_KEY=$LOCAL_SERVICE_ROLE_KEY \
 *   node scripts/seed-loopboard-local.mjs
 * Password = PGS_PREVIEW_FIXTURE_PASSWORD from .env.local (never printed).
 * Re-running resets the lab student's board (cards, task slots, card comments).
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

for (const name of [".env.local", ".env"]) {
  const path = resolve(process.cwd(), name);
  if (!existsSync(path)) continue;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const t = line.trim();
    const eq = t.indexOf("=");
    if (!t || t.startsWith("#") || eq < 1) continue;
    const key = t.slice(0, eq).trim();
    let value = t.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.PGS_PREVIEW_FIXTURE_PASSWORD;
if (!url || !serviceKey || !password || password.length < 16) throw new Error("Need local URL, service key and a 16+ char PGS_PREVIEW_FIXTURE_PASSWORD.");
const host = new URL(url).hostname;
const isLocal = /^(localhost|127\.0\.0\.1)$/.test(host);
const previewRef = process.env.PGS_LOOPBOARD_PREVIEW_REF ?? "";
const isNamedPreview =
  /^[a-z0-9]{20}$/.test(previewRef) &&
  host === `${previewRef}.supabase.co` &&
  previewRef !== (process.env.PGS_PREVIEW_PROJECT_REF ?? "") &&
  process.env.LOOPBOARD_SEED_CONFIRM === "I_UNDERSTAND_LAB_ONLY";
if (!isLocal && !isNamedPreview) throw new Error("Refusing: only local Supabase or the named Loopboard preview project.");

const STUDENT = { id: "e1000000-0000-4000-8000-000000000001", email: "loopboard-lab-student@pgs.lab", name: "Loopboard Lab Student", context: "student" };
const MENTOR = { id: "e2000000-0000-4000-8000-000000000002", email: "loopboard-lab-mentor@pgs.lab", name: "Loopboard Lab Mentor", context: "staff" };
// B2: a super admin who manages Loopboard card templates.
const SUPER = { id: "e5000000-0000-4000-8000-000000000004", email: "loopboard-lab-super@pgs.lab", name: "Loopboard Lab Super Admin", context: "staff" };
// R2b: a second mentor, NOT assigned to the lab student, to try fellow access (ask → approve → open).
const FELLOW = { id: "e6000000-0000-4000-8000-000000000005", email: "loopboard-lab-fellow@pgs.lab", name: "Loopboard Lab Fellow", context: "staff" };
// R1: a parent with an ACTIVE guardian link to the lab student (no student or staff profile).
const PARENT = { id: "e3000000-0000-4000-8000-000000000003", email: "loopboard-lab-parent@pgs.lab", name: "Loopboard Lab Parent", context: "guardian" };

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const must = (res, what) => {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
};

async function ensureUser(u) {
  const listed = must(await admin.auth.admin.listUsers({ page: 1, perPage: 1000 }), "list users");
  const existing = listed.users.find((x) => x.id === u.id || x.email === u.email);
  if (existing && (existing.id !== u.id || existing.email !== u.email)) throw new Error(`${u.email} / ${u.id} clash with an existing user.`);
  const meta = { full_name: u.name, pgs_context: u.context };
  if (existing) must(await admin.auth.admin.updateUserById(u.id, { password, email_confirm: true, user_metadata: meta }), "update user");
  else must(await admin.auth.admin.createUser({ id: u.id, email: u.email, password, email_confirm: true, user_metadata: meta }), "create user");
}

await ensureUser(STUDENT);
await ensureUser(MENTOR);
await ensureUser(PARENT);
await ensureUser(SUPER);
await ensureUser(FELLOW);
must(await admin.from("profiles").upsert({ id: STUDENT.id, full_name: STUDENT.name }, { onConflict: "id" }), "profile");

const role = must(await admin.from("staff_roles").select("id").eq("key", "mentor").single(), "mentor role");
must(await admin.from("staff_profiles").upsert({ user_id: MENTOR.id, role: "mentor", display_name: MENTOR.name, status: "active" }, { onConflict: "user_id" }), "staff profile");
const held = must(await admin.from("staff_role_assignments").select("id").eq("staff_user_id", MENTOR.id).eq("role_id", role.id).is("revoked_at", null).maybeSingle(), "role check");
if (!held) must(await admin.from("staff_role_assignments").insert({ staff_user_id: MENTOR.id, role_id: role.id, assigned_by: null, reason: "Loopboard local lab" }), "role grant");
must(await admin.from("staff_profiles").upsert({ user_id: FELLOW.id, role: "mentor", display_name: FELLOW.name, status: "active" }, { onConflict: "user_id" }), "fellow staff profile");
const fellowHeld = must(await admin.from("staff_role_assignments").select("id").eq("staff_user_id", FELLOW.id).eq("role_id", role.id).is("revoked_at", null).maybeSingle(), "fellow role check");
if (!fellowHeld) must(await admin.from("staff_role_assignments").insert({ staff_user_id: FELLOW.id, role_id: role.id, assigned_by: null, reason: "Loopboard local lab" }), "fellow role grant");
const superRole = must(await admin.from("staff_roles").select("id").eq("key", "super_admin").single(), "super_admin role");
must(await admin.from("staff_profiles").upsert({ user_id: SUPER.id, role: "super_admin", display_name: SUPER.name, status: "active" }, { onConflict: "user_id" }), "super staff profile");
const superHeld = must(await admin.from("staff_role_assignments").select("id").eq("staff_user_id", SUPER.id).eq("role_id", superRole.id).is("revoked_at", null).maybeSingle(), "super role check");
if (!superHeld) must(await admin.from("staff_role_assignments").insert({ staff_user_id: SUPER.id, role_id: superRole.id, assigned_by: null, reason: "Loopboard local lab" }), "super role grant");

const now = new Date();
const ends = new Date(now);
ends.setFullYear(ends.getFullYear() + 1);
const ent = must(await admin.from("premium_entitlements").select("id,status").eq("student_id", STUDENT.id).maybeSingle(), "entitlement check");
if (!ent) {
  must(await admin.from("premium_entitlements").insert({ student_id: STUDENT.id, status: "active", source: "admin_grant", plan_code: "12_month", duration_months: 12, approved_at: now.toISOString(), starts_at: now.toISOString(), ends_at: ends.toISOString() }), "entitlement");
} else if (ent.status !== "active") {
  must(await admin.from("premium_entitlements").update({ status: "active", starts_at: now.toISOString(), ends_at: ends.toISOString(), revoked_at: null }).eq("student_id", STUDENT.id), "entitlement reactivate");
}
must(await admin.from("premium_workspace_profiles").upsert({ student_id: STUDENT.id, pathway_label: "Loopboard Lab" }, { onConflict: "student_id" }), "workspace profile");

const assigned = must(await admin.from("mentor_assignments").select("mentor_id").eq("student_id", STUDENT.id).eq("status", "active").maybeSingle(), "assignment check");
if (!assigned) must(await admin.from("mentor_assignments").insert({ mentor_id: MENTOR.id, student_id: STUDENT.id, assigned_by: MENTOR.id, status: "active", reason: "Loopboard local lab" }), "assignment");
else if (assigned.mentor_id !== MENTOR.id) throw new Error("Lab student already has a different mentor.");

// Fresh board: default columns + rules, no cards, no task slots without files.
// Same rows as private.ensure_default_board_columns (not callable over REST).
must(await admin.from("student_board_columns").upsert([
  { student_id: STUDENT.id, key: "journey_map", title: "Journey Map", sort_order: 10, created_by: MENTOR.id, student_can_drop: true },
  { student_id: STUDENT.id, key: "in_progress", title: "In Progress", sort_order: 20, created_by: MENTOR.id, student_can_drop: true },
  { student_id: STUDENT.id, key: "draft_phase", title: "Draft Phase", sort_order: 30, created_by: MENTOR.id, student_can_drop: true },
  { student_id: STUDENT.id, key: "completed", title: "Completed", sort_order: 40, created_by: MENTOR.id, student_can_drop: false }
], { onConflict: "student_id,key", ignoreDuplicates: true }), "default columns");
must(await admin.from("workspace_comments").delete().eq("student_id", STUDENT.id).not("task_id", "is", null), "clear card threads");
must(await admin.from("student_tasks").delete().eq("student_id", STUDENT.id), "clear cards");
must(await admin.from("student_board_columns").update({ student_can_drop: true }).eq("student_id", STUDENT.id).in("key", ["journey_map", "in_progress", "draft_phase"]), "rules open");
must(await admin.from("student_board_columns").update({ student_can_drop: false }).eq("student_id", STUDENT.id).eq("key", "completed"), "rules completed");
const columns = must(await admin.from("student_board_columns").select("id,key").eq("student_id", STUDENT.id), "columns");
const col = Object.fromEntries(columns.map((c) => [c.key, c.id]));
if (!col.journey_map || !col.completed) throw new Error("Default board columns missing.");

const cards = [
  { title: "SOP writing", details: "First draft for your top university. Upload it here when it's ready.", accent: "pink", column: "journey_map", doc: true },
  { title: "Passport scan", details: "Clear colour scan of the photo page.", accent: "purple", column: "journey_map", doc: true },
  { title: "Shortlist 5 universities", details: "Use the Explore page and bring your list to our next call.", accent: "none", column: "journey_map", doc: false },
  { title: "IELTS practice test", details: "Upload your score report.", accent: "mint", column: "in_progress", doc: true },
  { title: "Kick-off call", details: "Done together on our first call.", accent: "green", column: "completed", doc: false }
];
let order = 1000;
for (const c of cards) {
  const task = must(await admin.from("student_tasks").insert({ student_id: STUDENT.id, column_id: col[c.column], title: c.title, details: c.details, accent: c.accent, sort_order: order, created_by: MENTOR.id, updated_by: MENTOR.id }).select("id").single(), `card ${c.title}`);
  order += 1000;
  if (!c.doc) continue;
  const slot = must(await admin.from("student_document_requirements").insert({ student_id: STUDENT.id, document_type: c.title, requirement_kind: "task", requested_by: MENTOR.id }).select("id").single(), `slot ${c.title}`);
  must(await admin.from("student_tasks").update({ document_requirement_id: slot.id }).eq("id", task.id), `link ${c.title}`);
}

const link = must(await admin.from("student_guardian_relationships").select("id,status").eq("student_id", STUDENT.id).ilike("guardian_email", PARENT.email).in("status", ["invited", "active"]).maybeSingle(), "guardian link check");
if (link) must(await admin.from("student_guardian_relationships").update({ guardian_user_id: PARENT.id, status: "active", accepted_at: new Date().toISOString() }).eq("id", link.id), "guardian link");
else must(await admin.from("student_guardian_relationships").insert({ student_id: STUDENT.id, guardian_user_id: PARENT.id, guardian_email: PARENT.email, relationship_label: "Parent", status: "active", accepted_at: new Date().toISOString(), invited_by: MENTOR.id }), "guardian link");

console.log(JSON.stringify({ ok: true, student: STUDENT.email, mentor: MENTOR.email, parent: PARENT.email, superAdmin: SUPER.email, fellow: FELLOW.email, cards: cards.length, password: "PGS_PREVIEW_FIXTURE_PASSWORD (.env.local)" }, null, 2));
