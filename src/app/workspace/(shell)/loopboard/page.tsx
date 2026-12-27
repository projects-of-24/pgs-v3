import { LoopboardLab } from "@/features/loopboard/loopboard-lab";
import { validUuid } from "@/lib/http";
import { can, requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Loopboard · PGS Workspace" };
export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

/**
 * WS-LOOP v1 (2026-12-27): the mentor's Loopboard inside Workspace.
 * Picker = the signed-in mentor's active assignments. The board itself is the
 * LB-4 live board on /api/staff/students/[id]/loopboard, which re-checks access
 * (assigned mentor or manage_all) on every request; `?student=` is only a hint.
 * Board look = owner Figma Track Progress board; drawer/thread = temporary UI.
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
  const { data: profiles } = ids.length
    ? await supabase.from("profiles").select("id,full_name").in("id", ids)
    : { data: [] };
  const names = new Map(((profiles ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name?.trim() || "Student"]));
  const students = ids.map((id) => ({ id, name: names.get(id) ?? "Student" }));

  const asked = typeof params.student === "string" && validUuid(params.student) ? params.student : null;
  const studentId = asked && (ids.includes(asked) || can(staff, "student_workspace.manage_all")) ? asked : students[0]?.id ?? null;
  const tab = params.tab === "docs" ? "docs" : "board";

  return (
    <div className="lb-ws">
      {students.length > 1 ? (
        <nav className="lb-picker" aria-label="Choose a student">
          {students.map((s) => (
            <a key={s.id} href={`/workspace/loopboard?student=${s.id}`} aria-current={s.id === studentId ? "page" : undefined}>
              {s.name}
            </a>
          ))}
        </nav>
      ) : null}
      {studentId ? (
        <LoopboardLab
          key={studentId}
          mode="live"
          api={`/api/staff/students/${studentId}/loopboard`}
          initialRole="mentor"
          initialTab={tab}
          heading={students.find((s) => s.id === studentId)?.name ?? "Loopboard"}
        />
      ) : (
        <p className="lb-ws__empty">No students are assigned to you yet. Once a student is assigned, their Loopboard opens here.</p>
      )}
    </div>
  );
}
