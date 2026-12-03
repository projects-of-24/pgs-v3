import { NextResponse } from "next/server";
import { searchLmsStudents } from "@/features/lms/lms-admin-data";
import { lmsApiError, requireLmsMenu } from "@/features/lms/lms-server";

/** GET /api/lms/admin/students?q= — PGS students by name, PGS code or email (20 at most; the first 20 by name with no q). */
export async function GET(request: Request) {
  try {
    await requireLmsMenu("lms-admin-access");
    const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
    return NextResponse.json({ ok: true, students: await searchLmsStudents(q) });
  } catch (error) {
    return lmsApiError(error);
  }
}
