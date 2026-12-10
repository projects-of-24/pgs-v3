import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readJsonObject } from "@/lib/http";
import { logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLmsCourseDetail } from "@/features/lms/lms-course-data";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";

/**
 * Shared shape of the creator APIs (/api/lms/teach/...): check the My courses tick, run the
 * database function (which checks ownership and status again), answer with the fresh course.
 */
export async function teachAction(
  run: (ctx: { supabase: SupabaseClient; userId: string }) => Promise<{ courseId: string; status?: number; extra?: Record<string, unknown> }>
) {
  try {
    const context = await requireLmsMenu("lms-teach-courses");
    const supabase = await createSupabaseServerClient();
    const result = await run({ supabase, userId: context.user.id });
    await flushLmsVideoTrash();
    const course = await loadLmsCourseDetail(result.courseId);
    return NextResponse.json({ ok: true, course, ...result.extra }, { status: result.status ?? 200 });
  } catch (error) {
    return lmsApiError(error);
  }
}

export async function callRpc<T = unknown>(supabase: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw lmsDatabaseError(error);
  return data as T;
}

type VersionTable = "lms_course_outcomes" | "lms_sections" | "lms_lessons" | "lms_resources";

/** The course a row belongs to (through RLS, so another creator's rows are "not found"). */
export async function courseIdOf(supabase: SupabaseClient, table: VersionTable, id: string): Promise<string> {
  const { data } = await supabase.from(table).select("course_version_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  const versionId = (data as { course_version_id?: string } | null)?.course_version_id;
  if (!versionId) throw new LmsHttpError(404, "Not found.");
  const { data: version } = await supabase.from("lms_course_versions").select("course_id").eq("id", versionId).maybeSingle();
  const courseId = (version as { course_id?: string } | null)?.course_id;
  if (!courseId) throw new LmsHttpError(404, "Not found.");
  return courseId;
}

export async function readBody(request: Request, maxBytes = 8_000) {
  return readJsonObject(request, maxBytes);
}

export async function idParam(params: Promise<{ id: string }>): Promise<string> {
  return requireUuidParam((await params).id);
}

export function stringField(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new LmsHttpError(422, "Check what you sent.");
  return value;
}

export function directionField(input: Record<string, unknown>): "up" | "down" {
  if (input.direction !== "up" && input.direction !== "down") throw new LmsHttpError(422, "Move up or down.");
  return input.direction;
}

export function optionalUuid(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  if (value === undefined || value === null || value === "") return null;
  return requireUuidParam(String(value));
}

/**
 * Deletes, at VdoCipher, videos the database queued because no kept lesson uses them any more.
 * The queue is server-only (service role), so no staff member can put another creator's video on it.
 * Never throws: failures go back on the queue for the next change.
 */
export async function flushLmsVideoTrash(): Promise<void> {
  try {
    const { vdoConfigured, vdoDelete } = await import("@/features/lms/lms-vdocipher");
    if (!vdoConfigured()) return;
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("lms_video_trash_take");
    if (error) throw error;
    const ids = Array.isArray(data) ? (data as string[]) : [];
    if (!ids.length) return;
    const failed = await vdoDelete(ids);
    if (failed.length) {
      const { error: putError } = await admin.rpc("lms_video_trash_put", { p_ids: failed });
      if (putError) throw putError;
    }
  } catch (error) {
    // The creator's change is already saved; the next change tries the queue again.
    logServerError("lms_video_trash_failed", error);
  }
}
