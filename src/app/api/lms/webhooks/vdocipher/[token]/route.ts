import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { vdoConfigured, vdoStatus } from "@/features/lms/lms-vdocipher";

export const dynamic = "force-dynamic";

const MAX_BODY = 64 * 1024;
const VIDEO_ID = /^[0-9a-zA-Z]{16,64}$/;

function tokenAllowed(token: string): boolean {
  const want = process.env.VDOCIPHER_WEBHOOK_TOKEN?.trim();
  if (!want || want.length < 24) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * VdoCipher's webhook, as OAS: POST /api/lms/webhooks/vdocipher/<VDOCIPHER_WEBHOOK_TOKEN>, set in
 * VdoCipher → Config → Web Hooks. Nobody is signed in. The body only says which video to look at:
 * the server asks VdoCipher for that video's status itself, so a forged call can't mark anything ready.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!tokenAllowed(token)) return NextResponse.json({ ok: false, message: "Not found." }, { status: 404 });
  if (!vdoConfigured()) return NextResponse.json({ ok: true, changed: 0 });
  const text = await request.text();
  let body: Record<string, unknown> = {};
  try {
    body = text.length <= MAX_BODY ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }
  const payload = (body.payload ?? {}) as Record<string, unknown>;
  const id = payload.id ?? payload.videoId ?? body.id ?? body.videoId;
  if (typeof id !== "string" || !VIDEO_ID.test(id)) return NextResponse.json({ ok: true, changed: 0 });
  try {
    const state = await vdoStatus(id);
    const { data, error } = await createSupabaseAdminClient().rpc("lms_video_mark_by_id", { p_video_id: id, p_status: state.status, p_seconds: state.seconds });
    if (error) return NextResponse.json({ ok: false }, { status: 500 });
    return NextResponse.json({ ok: true, changed: Number(data ?? 0) });
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 });
  }
}
