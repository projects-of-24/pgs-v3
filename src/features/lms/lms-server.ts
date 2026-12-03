import "server-only";
import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { getStaffContext, StaffAuthorizationError, type StaffContext } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isLmsNavKey, type LmsNavKey } from "@/features/lms/lms-menus";

/** An error the API turns into a JSON answer with this status. */
export class LmsHttpError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 422,
    message: string,
    public readonly errors?: Record<string, string>
  ) {
    super(message);
  }
}

/** LMS menus of the signed-in staff member (Super Admin → all), straight from the database. */
export async function loadMyLmsMenus(): Promise<Set<LmsNavKey>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("lms_my_menus");
  if (error) {
    // Migration not applied yet → nobody has LMS menus (fail closed).
    return new Set();
  }
  return new Set((Array.isArray(data) ? data : []).filter((key): key is LmsNavKey => typeof key === "string" && isLmsNavKey(key)));
}

/**
 * The server check every LMS route and page runs first: an active staff member with this menu
 * ticked (or Super Admin). The database functions check the same tick again on every write.
 */
export async function requireLmsMenu(key: LmsNavKey): Promise<StaffContext> {
  const context = await getStaffContext();
  if (!context) throw new StaffAuthorizationError(401, "Please sign in with an active staff account.");
  const menus = await loadMyLmsMenus();
  if (!menus.has(key)) throw new StaffAuthorizationError(403, "You do not have this LMS menu.");
  return context;
}

type PostgrestLikeError = { code?: string; message?: string } | null;

/** Turns a database refusal into an LMS error with the right status. */
export function lmsDatabaseError(error: PostgrestLikeError): LmsHttpError {
  const message = error?.message?.trim() || "Unable to save. Try again.";
  if (error?.code === "42501") return new LmsHttpError(403, "You do not have this LMS menu.");
  if (error?.code === "P0002") return new LmsHttpError(404, message);
  if (error?.code === "P0001") return new LmsHttpError(422, message);
  if (error?.code === "23505") return new LmsHttpError(409, "That name is already used.");
  return new LmsHttpError(400, "Unable to save. Try again.");
}

export function lmsApiError(error: unknown) {
  if (error instanceof LmsHttpError) {
    return NextResponse.json(
      { ok: false, message: error.message, ...(error.errors ? { errors: error.errors } : {}) },
      { status: error.status }
    );
  }
  if (error instanceof StaffAuthorizationError) return jsonError(error.message, error.status);
  if (error instanceof Error && (error.message === "Request is too large." || error.message === "Invalid request.")) {
    return jsonError(error.message, 400);
  }
  return jsonError("Unable to complete the LMS request.", 400);
}

export function requireUuidParam(value: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new LmsHttpError(404, "Not found.");
  }
  return value;
}

/** Page version of requireLmsMenu: a person without the tick gets a 404, not a hint the page exists. */
export async function requireLmsMenuPage(key: LmsNavKey): Promise<StaffContext> {
  try {
    return await requireLmsMenu(key);
  } catch {
    notFound();
  }
}

/** Like requireLmsMenu, for a route several menus may use (any one is enough). */
export async function requireAnyLmsMenu(keys: LmsNavKey[]): Promise<StaffContext> {
  const context = await getStaffContext();
  if (!context) throw new StaffAuthorizationError(401, "Please sign in with an active staff account.");
  const menus = await loadMyLmsMenus();
  if (!keys.some((key) => menus.has(key))) throw new StaffAuthorizationError(403, "You do not have this LMS menu.");
  return context;
}
