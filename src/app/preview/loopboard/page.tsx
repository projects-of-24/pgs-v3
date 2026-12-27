/**
 * LB-LAB (2026-12-26) — Loopboard workflow lab.
 * Student / Mentor switch · per-column rules · doc upload = submit · review → thread.
 * Backend = /api/preview/loopboard (in-memory, dev only). No database yet (LB-3).
 * Board look follows owner Figma Track Progress Premium board `17041:13192` (black stage, 4 grey columns, accent tickets).
 * Card drawer / thread / upload chip / badges = TEMPORARY simple versions until owner Figma.
 */
import { LoopboardLab } from "@/features/loopboard/loopboard-lab";

export const dynamic = "force-dynamic";

export const metadata = { title: "Loopboard lab · PGS" };

export default async function LoopboardLabPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return <LoopboardLab initialRole={params.face === "mentor" ? "mentor" : "student"} initialTab={params.tab === "docs" ? "docs" : "board"} />;
}
