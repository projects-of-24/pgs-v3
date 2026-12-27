/**
 * LB-4 (2026-12-27): Loopboard on the REAL database.
 * Same board UI as /preview/loopboard, but the role comes from the login:
 *   ?face=student  → the signed-in Premium student's own board  (/api/premium/loopboard)
 *   ?face=mentor   → the first student assigned to the signed-in mentor, or ?student=<uuid>
 *                    (/api/staff/students/<id>/loopboard)
 * All rules are enforced by the LB-3 database functions, not by this page.
 */
import { notFound } from "next/navigation";
import { LoopboardLab } from "@/features/loopboard/loopboard-lab";
import { validUuid } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Loopboard live · PGS" };

type Params = Record<string, string | string[] | undefined>;

function Note({ children }: { children: React.ReactNode }) {
  return (
    <main className="lb-lab">
      <p className="lb-muted" role="status">{children}</p>
    </main>
  );
}

export default async function LoopboardLivePage({ searchParams }: { searchParams: Promise<Params> }) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const params = await searchParams;
  const tab = params.tab === "docs" ? "docs" : "board";
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return <Note>Sign in first: students at <a href="/login">/login</a>, mentors at <a href="/workspace/login">/workspace/login</a>. Then open this page again.</Note>;
  }

  if (params.face !== "mentor") {
    return <LoopboardLab mode="live" api="/api/premium/loopboard" initialRole="student" initialTab={tab} />;
  }

  let studentId = typeof params.student === "string" && validUuid(params.student) ? params.student : null;
  if (!studentId) {
    const { data } = await supabase
      .from("mentor_assignments")
      .select("student_id")
      .eq("mentor_id", auth.user.id)
      .eq("status", "active")
      .order("assigned_at")
      .limit(1)
      .maybeSingle();
    studentId = (data as { student_id: string } | null)?.student_id ?? null;
  }
  if (!studentId) return <Note>No student is assigned to this account. Add <code>?student=&lt;id&gt;</code> to open a board.</Note>;
  return <LoopboardLab mode="live" api={`/api/staff/students/${studentId}/loopboard`} initialRole="mentor" initialTab={tab} />;
}
