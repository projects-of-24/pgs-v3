import "@/features/loopboard/loopboard-overview.css";
import "@/features/loopboard/loopboard-access.css";
import { LoopboardLab } from "@/features/loopboard/loopboard-lab";
import { loadLoopboardOverview } from "@/features/loopboard/overview-server";
import { listTemplateOptions } from "@/features/loopboard/templates-server";
import { COLUMN_KEYS, COLUMN_TITLES } from "@/features/loopboard/rules";
import { validUuid } from "@/lib/http";
import { can, requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Loopboard · PGS Workspace" };
export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

const SHORT: Record<(typeof COLUMN_KEYS)[number], string> = {
  journey_map: "Map",
  in_progress: "Doing",
  draft_phase: "Draft",
  completed: "Done"
};

function since(iso: string | null): string {
  if (!iso) return "No activity yet";
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/**
 * WS-LOOP / LB-6 (2026-12-27): Workspace Loopboard.
 * - No `?student=` → overview table of the signed-in mentor's assigned students (owner pick).
 * - `?student=<id>` → that student's live board (LB-4). The staff API re-checks access
 *   (assigned mentor or manage_all) on every request; `?student=` is only a hint.
 * R2b: a fellow mentor also sees "Shared with you" (approved, unexpired Loopboard grants) and opens
 * those boards view-only or with edit, as granted. The staff API re-checks the grant on every request.
 * Board look = owner Figma Track Progress board; table + drawer/thread = temporary UI until Figma.
 */
export default async function WorkspaceLoopboardPage({ searchParams }: { searchParams: Promise<Params> }) {
  const staff = await requireStaffPermission("student_workspace.read");
  const params = await searchParams;
  const supabase = await createSupabaseServerClient();

  const { data: rows } = await supabase
    .from("mentor_assignments")
    .select("student_id,assigned_at")
    .eq("mentor_id", staff.user.id)
    .eq("status", "active")
    .order("assigned_at");
  const ids = ((rows ?? []) as Array<{ student_id: string }>).map((row) => row.student_id);

  const { data: sharedRows } = await supabase.rpc("loopboard_shared_with_me");
  const shared = ((sharedRows ?? []) as Array<{ student_id: string; student_name: string; level: string; expires_at: string }>)
    .filter((g) => g.level === "view" || g.level === "edit")
    .map((g) => ({ studentId: g.student_id, name: g.student_name, level: g.level as "view" | "edit", until: g.expires_at }));
  const canApprove = can(staff, "loopboard.access.approve");
  const canTags = can(staff, "loopboard.tags.manage");

  const asked = typeof params.student === "string" && validUuid(params.student) ? params.student : null;
  const manages = Boolean(asked && (ids.includes(asked) || can(staff, "student_workspace.manage_all")));
  const grant = asked && !manages ? shared.find((g) => g.studentId === asked) : undefined;
  const studentId = asked && (manages || grant) ? asked : null;

  const nameIds = studentId && !ids.includes(studentId) && !grant ? [...ids, studentId] : ids;
  const { data: profiles } = nameIds.length ? await supabase.from("profiles").select("id,full_name").in("id", nameIds) : { data: [] };
  const names = new Map(((profiles ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name?.trim() || "Student"]));
  const students = ids.map((id) => ({ id, name: names.get(id) ?? "Student" }));

  if (studentId) {
    const tab = params.tab === "docs" ? "docs" : "board";
    // D1: an edit fellow may apply templates too; a view fellow changes nothing.
    const templates = can(staff, "student_workspace.manage") && grant?.level !== "view" ? await listTemplateOptions(supabase) : undefined;
    return (
      <div className="lb-ws">
        <nav className="lb-ws__back" aria-label="Loopboard">
          <a href="/workspace/loopboard">← All students</a>
          <a href="/workspace/loopboard/templates">Templates</a>
          {canApprove ? <a href="/workspace/loopboard/access">Access requests</a> : null}
          {canTags ? <a href="/workspace/loopboard/tags">Tags and quick replies</a> : null}
        </nav>
        <LoopboardLab
          key={studentId}
          mode="live"
          api={`/api/staff/students/${studentId}/loopboard`}
          initialRole="mentor"
          initialTab={tab}
          heading={grant ? grant.name : (names.get(studentId) ?? "Loopboard")}
          templates={templates}
          fellow={grant ? { level: grant.level, until: grant.until } : undefined}
          manageAccess={manages}
        />
      </div>
    );
  }

  const overview = await loadLoopboardOverview(supabase, students);
  const waiting = overview.reduce((sum, row) => sum + row.toReview, 0);
  const ideas = overview.reduce((sum, row) => sum + row.suggestions, 0);

  return (
    <div className="lb-ws lb-ov">
      <header className="lb-ov__head">
        <p className="lb-ov__eyebrow">Workspace · Loopboard</p>
        <h1 className="lb-ov__title">All students</h1>
        <p className="lb-ov__links">
          <a href="/workspace/loopboard/templates">Card templates →</a>
          {canApprove ? <> · <a href="/workspace/loopboard/access">Access requests →</a></> : null}
          {canTags ? <> · <a href="/workspace/loopboard/tags">Tags and quick replies →</a></> : null}
        </p>
        <p className="lb-ov__lede">
          {overview.length
            ? `${overview.length} ${overview.length === 1 ? "student" : "students"} · ${waiting} ${waiting === 1 ? "document" : "documents"} waiting for your review${ideas ? ` · ${ideas} ${ideas === 1 ? "suggestion" : "suggestions"} to accept or decline` : ""}`
            : shared.length
              ? "No students are assigned to you. Boards colleagues shared with you are below."
              : "No students are assigned to you yet. Once a student is assigned, their Loopboard shows up here."}
        </p>
      </header>
      {overview.length ? (
        <div className="lb-ov__scroll" role="region" aria-label="Students and their Loopboard" tabIndex={0}>
          <table className="lb-ov__table">
            <caption className="lb-ov__sr">Cards per column for each of your students. Students with documents to review come first.</caption>
            <thead>
              <tr>
                <th scope="col">Student</th>
                {COLUMN_KEYS.map((key) => (
                  <th key={key} scope="col" className="lb-ov__num">
                    <abbr title={COLUMN_TITLES[key]}>{SHORT[key]}</abbr>
                  </th>
                ))}
                <th scope="col" className="lb-ov__num">Review</th>
                <th scope="col">Last activity</th>
              </tr>
            </thead>
            <tbody>
              {overview.map((row) => (
                <tr key={row.studentId} className={row.toReview || row.suggestions ? "has-review" : undefined}>
                  <th scope="row">
                    <a className="lb-ov__name" href={`/workspace/loopboard?student=${row.studentId}`}>
                      {row.name}
                      <span className="lb-ov__sr"> · open board</span>
                    </a>
                  </th>
                  {COLUMN_KEYS.map((key) => (
                    <td key={key} className="lb-ov__num">
                      {row.counts[key]}
                    </td>
                  ))}
                  <td className="lb-ov__num">
                    {row.toReview ? (
                      <span className="lb-ov__flag">
                        <span aria-hidden="true">⚑ </span>
                        {row.toReview}
                      </span>
                    ) : null}
                    {row.suggestions ? (
                      <span className="lb-ov__flag">
                        {row.toReview ? " " : null}
                        {row.suggestions} suggested
                      </span>
                    ) : null}
                    {!row.toReview && !row.suggestions ? <span aria-label="none">–</span> : null}
                  </td>
                  <td>{since(row.lastActivity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {shared.length ? (
        <section className="lb-ov__shared" aria-labelledby="lb-ov-shared">
          <h2 id="lb-ov-shared" className="lb-ov__h2">Shared with you</h2>
          <p className="lb-ov__lede">Boards a colleague asked you to help on. You see the board only, until the date shown.</p>
          <div className="lb-ov__scroll" role="region" aria-label="Boards shared with you" tabIndex={0}>
            <table className="lb-ov__table">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Your access</th>
                  <th scope="col">Until</th>
                </tr>
              </thead>
              <tbody>
                {shared.map((g) => (
                  <tr key={g.studentId}>
                    <th scope="row">
                      <a className="lb-ov__name" href={`/workspace/loopboard?student=${g.studentId}`}>
                        {g.name}
                        <span className="lb-ov__sr"> · open board</span>
                      </a>
                    </th>
                    <td>{g.level === "edit" ? "Edit cards" : "View only"}</td>
                    <td>{new Date(g.until).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
