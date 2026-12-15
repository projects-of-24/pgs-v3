/**
 * Reads what the Zoho Bookings workflow posts to /api/webhooks/zoho-bookings.
 * The workflow's custom function (Deluge) posts the booking's `bookingInfo` map as JSON with an `event`
 * ("booked", "rescheduled", "cancelled", "completed", "no_show"). Zoho does not publish one fixed shape for
 * that map, so the common names are all accepted; anything else is kept in raw_payload.
 * Pure: no database, so it can be tested.
 */

export type BookingStatus = "scheduled" | "rescheduled" | "cancelled" | "completed" | "no_show";

export type ParsedBooking = {
  bookingId: string;
  status: BookingStatus;
  consultationName: string | null;
  studentName: string;
  studentEmail: string;
  studentPhone: string | null;
  hostName: string | null;
  hostEmail: string | null;
  startTime: string;
  endTime: string | null;
  durationMinutes: number | null;
  timezone: string;
  meetingProvider: string | null;
  meetingUrl: string | null;
  hostStartUrl: string | null;
  customAnswers: Record<string, string>;
  /** call_leads.id, passed in the booking page link and returned by Zoho. */
  ref: string | null;
  /** When it was booked (Zoho's booked_on), if Zoho says. */
  bookedOn: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function text(value: unknown, max: number): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, max) : null;
}

function pick(sources: Json[], names: string[], max: number): string | null {
  for (const source of sources) {
    for (const name of names) {
      const value = text(source[name], max);
      if (value) return value;
    }
  }
  return null;
}

function httpsUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString().slice(0, 2000) : null;
  } catch {
    return null;
  }
}

export function statusOf(event: string | null): BookingStatus | null {
  const value = (event ?? "").toLowerCase().replace(/[\s-]+/g, "_");
  if (!value) return null;
  if (/cancel/.test(value)) return "cancelled";
  if (/resched/.test(value)) return "rescheduled";
  if (/no_?show/.test(value)) return "no_show";
  if (/complet/.test(value)) return "completed";
  if (/book|schedul|upcoming|confirm|create/.test(value)) return "scheduled";
  return null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** The offset of a time zone at a moment, in minutes (Asia/Kolkata → 330). */
function offsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

function validZone(zone: string | null): string {
  if (!zone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * ISO times with an offset are taken as they are. Zoho's own "18-Dec-2026 11:30:00" (or "2026-12-18 11:30:00",
 * with an optional am/pm) is a time in the booking's time zone.
 */
export function parseBookingTime(value: string | null, timeZone: string): string | null {
  if (!value) return null;
  if (/T.*(Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  let match = /^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?$/i.exec(value);
  let year: number, month: number, day: number, rest: RegExpExecArray;
  if (match) {
    day = Number(match[1]); month = MONTHS[match[2].toLowerCase()] ?? 0; year = Number(match[3]); rest = match;
  } else {
    match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?$/i.exec(value);
    if (!match) return null;
    year = Number(match[1]); month = Number(match[2]); day = Number(match[3]); rest = match;
  }
  let hour = Number(rest[4]);
  const minute = Number(rest[5]);
  const second = Number(rest[6] ?? 0);
  const meridiem = rest[7]?.toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  if (!month || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  // The offset at that moment (twice, so a change of offset on that day lands right).
  let utc = local - offsetMinutes(timeZone, new Date(local)) * 60_000;
  utc = local - offsetMinutes(timeZone, new Date(utc)) * 60_000;
  return new Date(utc).toISOString();
}

function answersOf(sources: Json[]): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const source of sources) {
    for (const name of ["customer_more_info", "custom_fields", "additional_fields", "customer_details", "custom_answers"]) {
      const value = source[name];
      if (isObject(value)) {
        for (const [key, answer] of Object.entries(value).slice(0, 40)) {
          const cleaned = text(answer, 500);
          if (cleaned) answers[key.slice(0, 80)] = cleaned;
        }
      } else if (Array.isArray(value)) {
        // [{ "label"/"name": …, "value": … }]
        for (const item of value.slice(0, 40)) {
          if (!isObject(item)) continue;
          const key = text(item.name ?? item.label ?? item.field, 80);
          const cleaned = text(item.value ?? item.answer, 500);
          if (key && cleaned) answers[key] = cleaned;
        }
      }
    }
  }
  return answers;
}

function refOf(sources: Json[], answers: Record<string, string>): string | null {
  const direct = pick(sources, ["pgs_ref", "pgsRef", "PGS_REF"], 80);
  const fromAnswers = Object.entries(answers).find(([key]) => /^pgs[\s_-]?ref$/i.test(key.trim()))?.[1] ?? null;
  const value = (direct ?? fromAnswers ?? "").trim();
  return UUID.test(value) ? value.toLowerCase() : null;
}

export type ParseResult = { ok: true; booking: ParsedBooking } | { ok: false; error: string };

export function parseBookingWebhook(body: Json): ParseResult {
  const info = [body.bookingInfo, body.booking_info, body.booking, body.data].find(isObject) ?? body;
  const meeting = [info.meeting_info, info.meetingInfo, body.meeting_info].find(isObject) ?? {};
  const sources = [info, body];
  // The API writes "#LE-00010"; the id itself is "LE-00010".
  const bookingId = pick(sources, ["booking_id", "bookingId", "booking_number", "id"], 80)?.replace(/^#/, "") || null;
  if (!bookingId) return { ok: false, error: "No booking id." };
  const status = statusOf(pick([body, info], ["event", "action", "status", "booking_status"], 40)) ?? "scheduled";
  const studentEmail = (pick(sources, ["customer_email", "customerEmail", "email"], 254) ?? "").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentEmail)) return { ok: false, error: "No customer email." };
  const studentName = pick(sources, ["customer_name", "customerName", "name"], 200) ?? studentEmail;
  const timezone = validZone(pick(sources, ["time_zone", "timezone", "timeZone", "customer_time_zone"], 64));
  const startTime = parseBookingTime(pick(sources, ["iso_start_time", "start_time", "startTime", "from"], 40), timezone);
  if (!startTime) return { ok: false, error: "No start time." };
  const duration = Number.parseInt(pick(sources, ["duration", "duration_minutes", "service_duration"], 10) ?? "", 10);
  const durationMinutes = Number.isFinite(duration) && duration > 0 && duration <= 600 ? duration : null;
  const endTime = parseBookingTime(pick(sources, ["iso_end_time", "end_time", "endTime", "to"], 40), timezone)
    ?? (durationMinutes ? new Date(new Date(startTime).getTime() + durationMinutes * 60_000).toISOString() : null);
  const meetingUrl = httpsUrl(pick([meeting, info], ["join_link", "joinLink", "meeting_link", "meeting_url", "meetingLink", "url", "link"], 2000));
  const hostStartUrl = httpsUrl(pick([meeting, info], ["start_link", "startLink", "host_link", "host_start_url", "hostLink"], 2000));
  const customAnswers = answersOf(sources);
  return {
    ok: true,
    booking: {
      bookingId,
      status,
      consultationName: pick(sources, ["service_name", "serviceName", "consultation_name"], 200),
      studentName,
      studentEmail,
      studentPhone: pick(sources, ["customer_contact_no", "customer_phone", "customerPhone", "contact_number", "phone"], 40),
      hostName: pick(sources, ["staff_name", "staffName", "consultant_name"], 200),
      hostEmail: (pick(sources, ["staff_email", "staffEmail", "consultant_email"], 254) ?? "").toLowerCase() || null,
      startTime,
      endTime: endTime && endTime >= startTime ? endTime : null,
      durationMinutes,
      timezone,
      meetingProvider: meetingUrl ? (/zoho/i.test(meetingUrl) ? "zoho_meeting" : "other") : null,
      meetingUrl,
      hostStartUrl,
      customAnswers,
      ref: refOf(sources, customAnswers),
      bookedOn: parseBookingTime(pick(sources, ["booked_on", "bookedOn"], 40), timezone)
    }
  };
}

/** "Thu 17 Dec 2026 · 11:30 am IST" in the call's time zone (India by default). */
export function callTimeLabel(startTime: string, timeZone = DEFAULT_TIMEZONE): string {
  const zone = validZone(timeZone);
  const date = new Date(startTime);
  const day = new Intl.DateTimeFormat("en-IN", { timeZone: zone, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(date).toLowerCase();
  const name = zone === "Asia/Kolkata" ? "IST" : zone;
  return `${day} · ${time} ${name}`;
}
