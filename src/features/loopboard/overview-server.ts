import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { COLUMN_KEYS, type ColumnKey } from "./rules";

/**
 * LB-6 (2026-12-27, owner pick "Overview table"): one row per assigned student.
 * Reads run as the signed-in mentor (RLS) and only for the ids passed in, which the
 * page takes from that mentor's own active assignments: never fetch-all-then-hide.
 */
export type OverviewRow = {
  studentId: string;
  name: string;
  counts: Record<ColumnKey, number>;
  /** B3: student suggestions waiting for the mentor to accept or decline. */
  suggestions: number;
  /** Clean card documents waiting for the mentor's decision. */
  toReview: number;
  /** Latest card change, upload or thread comment (ISO), or null for an empty board. */
  lastActivity: string | null;
};

type TaskRow = { student_id: string; column_id: string; updated_at: string; document_requirement_id: string | null; status: string };
type ColumnRow = { id: string; student_id: string; key: string };
type DocRow = { student_id: string; qc_status: string; scan_status: string; uploaded_at: string; superseded_at: string | null; archived_at: string | null; purged_at: string | null };
type CommentRow = { student_id: string; created_at: string };

const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

export async function loadLoopboardOverview(client: SupabaseClient, students: Array<{ id: string; name: string }>): Promise<OverviewRow[]> {
  const ids = students.map((s) => s.id);
  if (!ids.length) return [];

  const [columnsRes, tasksRes, commentsRes] = await Promise.all([
    client.from("student_board_columns").select("id,student_id,key").in("student_id", ids),
    client.from("student_tasks").select("student_id,column_id,updated_at,document_requirement_id,status").in("student_id", ids),
    client.from("workspace_comments").select("student_id,created_at").in("student_id", ids).not("task_id", "is", null)
  ]);
  // Only documents on slots that belong to a card on the board (a deleted card keeps its documents).
  const slotIds = ((tasksRes.data ?? []) as TaskRow[]).map((t) => t.document_requirement_id).filter((id): id is string => Boolean(id));
  const docsRes = slotIds.length
    ? await client
        .from("student_documents")
        .select("student_id,qc_status,scan_status,uploaded_at,superseded_at,archived_at,purged_at")
        .in("student_id", ids)
        .in("requirement_id", slotIds)
    : { data: [] };

  const keyById = new Map(((columnsRes.data ?? []) as ColumnRow[]).map((c) => [c.id, c.key]));
  const rows = new Map<string, OverviewRow>(
    students.map((s) => [
      s.id,
      { studentId: s.id, name: s.name, counts: Object.fromEntries(COLUMN_KEYS.map((k) => [k, 0])) as Record<ColumnKey, number>, suggestions: 0, toReview: 0, lastActivity: null }
    ])
  );

  for (const t of (tasksRes.data ?? []) as TaskRow[]) {
    const row = rows.get(t.student_id);
    const key = keyById.get(t.column_id);
    if (!row) continue;
    if (t.status === "suggested") row.suggestions += 1;
    else if (key && (COLUMN_KEYS as readonly string[]).includes(key)) row.counts[key as ColumnKey] += 1;
    row.lastActivity = later(row.lastActivity, t.updated_at);
  }
  for (const d of (docsRes.data ?? []) as DocRow[]) {
    const row = rows.get(d.student_id);
    if (!row || d.archived_at || d.purged_at) continue;
    row.lastActivity = later(row.lastActivity, d.uploaded_at);
    if (!d.superseded_at && d.scan_status === "clean" && ["pending", "in_review", "in_draft"].includes(d.qc_status)) row.toReview += 1;
  }
  for (const c of (commentsRes.data ?? []) as CommentRow[]) {
    const row = rows.get(c.student_id);
    if (row) row.lastActivity = later(row.lastActivity, c.created_at);
  }

  return [...rows.values()].sort(
    (a, b) => b.toReview + b.suggestions - (a.toReview + a.suggestions) || (b.lastActivity ?? "").localeCompare(a.lastActivity ?? "") || a.name.localeCompare(b.name)
  );
}
