import "server-only";
import type { LmsNavKey } from "@/features/lms/lms-menus";
import { LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, optionalUuid, stringField } from "@/features/lms/lms-teach-api";
import { StaffAuthorizationError } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** The webinar form as database arguments. The database checks the rules again, in words. */
export function webinarArgs(input: Record<string, unknown>) {
  // "Start when approved": no time now; approving sets it.
  const instant = input.instant === true;
  const at = stringField(input, "scheduled_at");
  if (!instant && (!at || Number.isNaN(Date.parse(at)))) throw new LmsHttpError(422, "Pick a date and time.");
  const whole = (key: string, message: string) => {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value)) throw new LmsHttpError(422, message);
    return value;
  };
  return {
    p_title: stringField(input, "title"),
    p_description: stringField(input, "description") || null,
    p_at: instant ? null : new Date(at).toISOString(),
    p_mins: whole("duration_mins", "Length is in whole minutes."),
    p_seats: whole("max_seats", "Seats is a whole number."),
    p_course: optionalUuid(input, "course_id")
  };
}

/** Only ever send people to Zoho Meeting from the open routes. */
export function isZohoMeetingLink(link: unknown): link is string {
  if (typeof link !== "string") return false;
  try {
    const url = new URL(link);
    return url.protocol === "https:" && /(^|\.)zoho\.(in|com|eu|com\.au|jp|com\.cn|sa|ca)$/.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * GET open routes: the teacher's start link (host) or an admin's join link (participant), as a
 * redirect, so the link is never written into a page. Errors come back as short plain text,
 * because the route opens in its own tab.
 */
export async function openWebinarMeeting(menu: LmsNavKey, side: "teach" | "admin", rawId: string): Promise<Response> {
  try {
    await requireLmsMenu(menu);
    const id = requireUuidParam(rawId);
    const supabase = await createSupabaseServerClient();
    const link = await callRpc<string>(supabase, "lms_webinar_open_link", { p_id: id, p_side: side });
    if (!isZohoMeetingLink(link)) return plain(502, "The meeting link from Zoho doesn't look right. Ask an admin to check it.");
    return new Response(null, { status: 303, headers: { Location: link, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    const status = error instanceof LmsHttpError ? error.status : error instanceof StaffAuthorizationError ? error.status : 500;
    const message = error instanceof Error && status < 500 ? error.message : "The meeting couldn't be opened. Try again.";
    return plain(status, message);
  }
}

function plain(status: number, message: string): Response {
  return new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
