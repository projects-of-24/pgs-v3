import "server-only";
import { jsonError } from "@/lib/http";
import { logServerError } from "@/lib/server-security";
import { staffWithOpsMenu } from "@/lib/ops-menus-server";
import { getStaffContext, StaffAuthorizationError } from "@/lib/staff-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isOptionListKey, OPTION_LISTS, type OptionListKey, type PopupOption } from "@/features/popups/popup-registry";

export class PopupHttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

/** The labels a visitor can pick, in the order they were added. */
export async function loadPopupLabels(key: OptionListKey): Promise<string[]> {
  const { data, error } = await createSupabaseAdminClient().from(OPTION_LISTS[key].table).select("label").order("position");
  if (error) throw error;
  return (data ?? []).map((row) => String(row.label));
}

export async function requirePopupManager(): Promise<void> {
  const context = await getStaffContext();
  if (!context) throw new StaffAuthorizationError(401, "Please sign in with an active staff account.");
  // Super Admin, or Popups ticked in Edit Permissions (the database checks the same tick).
  if (!(await staffWithOpsMenu("ops-popups"))) throw new StaffAuthorizationError(403, "You do not have the Popups menu.");
}

/** Admin list. Uses the signed-in session, so the database checks the Super Admin role as well. */
export async function listPopupOptions(key: OptionListKey): Promise<PopupOption[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from(OPTION_LISTS[key].table).select("id,label").order("position");
  if (error) throw error;
  return (data ?? []) as PopupOption[];
}

export function popupKeyFrom(value: string): OptionListKey {
  if (!isOptionListKey(value)) throw new PopupHttpError(404, "Popup not found.");
  return value;
}

/** Turns a failed write into a message the Super Admin can act on. */
export function popupWriteError(error: { code?: string; message: string }): Error {
  if (error.code === "23505") return new PopupHttpError(409, "That option is already in this list.");
  if (error.code === "P0001") return new PopupHttpError(409, error.message);
  return new Error(error.message);
}

export function popupApiError(error: unknown) {
  if (error instanceof PopupHttpError || error instanceof StaffAuthorizationError) return jsonError(error.message, error.status);
  logServerError("popup_options_failed", error);
  return jsonError("Unable to save the popup. Please try again.", 500);
}
