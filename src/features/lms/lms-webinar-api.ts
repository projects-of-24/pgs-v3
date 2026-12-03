import "server-only";
import { LmsHttpError } from "@/features/lms/lms-server";
import { optionalUuid, stringField } from "@/features/lms/lms-teach-api";

/** The webinar form as database arguments. The database checks the rules again, in words. */
export function webinarArgs(input: Record<string, unknown>) {
  const at = stringField(input, "scheduled_at");
  if (!at || Number.isNaN(Date.parse(at))) throw new LmsHttpError(422, "Pick a date and time.");
  const whole = (key: string, message: string) => {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value)) throw new LmsHttpError(422, message);
    return value;
  };
  return {
    p_title: stringField(input, "title"),
    p_description: stringField(input, "description") || null,
    p_at: new Date(at).toISOString(),
    p_mins: whole("duration_mins", "Length is in whole minutes."),
    p_seats: whole("max_seats", "Seats is a whole number."),
    p_course: optionalUuid(input, "course_id")
  };
}
