import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { logServerError } from "@/lib/server-security";
import { staffWithOpsMenu } from "@/lib/ops-menus-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { callPopupOf } from "@/features/popups/quick-call-text";
import { BookingCallsSearch } from "./search-box";
import { SyncButton } from "./sync-button";

export const dynamic = "force-dynamic";

/**
 * /ops/booking-calls: every quick call booked through Zoho Bookings (call_bookings). Super Admin only for now
 * (approved design, 15 Dec 2026): mentors get it later. Read with the service role after the role check, because
 * the host's start link is not readable by signed-in users.
 */

const TABS = { upcoming: "Upcoming", today: "Today", past: "Past", cancelled: "Cancelled" } as const;
type Tab = keyof typeof TABS;

/** Which button the call was booked from (call_bookings.call_from, 16 Dec 2026). */
const FROM = { all: "All", quick: "Quick call", journey: "Premium journey", schedule: "Schedule now", feed: "Feed appointment", scholarship: "Scholarship call" } as const;
type From = keyof typeof FROM;
const CALL_FROM: Record<Exclude<From, "all">, string> = { quick: "QUICK CALL", journey: "PREMIUM JOURNEY QUICK CALL", schedule: "SCHEDULE NOW CALL", feed: "FEED BOOK APPOINTMENT", scholarship: "SCHOLARSHIP CALL" };
const FROM_LABEL: Record<string, string> = { "QUICK CALL": "Quick call", "PREMIUM JOURNEY QUICK CALL": "Premium journey", "SCHEDULE NOW CALL": "Schedule now", "FEED BOOK APPOINTMENT": "Feed appointment", "SCHOLARSHIP CALL": "Scholarship call" };
const FROM_CHIP: Record<string, { background: string; color: string }> = {
  "QUICK CALL": { background: "#e3eefb", color: "#123f73" },
  "PREMIUM JOURNEY QUICK CALL": { background: "#fdf0d5", color: "#7a4a00" },
  "SCHEDULE NOW CALL": { background: "#e0f5ec", color: "#0b5a3c" },
  "FEED BOOK APPOINTMENT": { background: "#fde4ec", color: "#8a1840" },
  "SCHOLARSHIP CALL": { background: "#ece0fb", color: "#4b1d8c" }
};

function hrefOf(tab: Tab, from: From, q = ""): string {
  const params = new URLSearchParams();
  if (tab !== "upcoming") params.set("tab", tab);
  if (from !== "all") params.set("from", from);
  if (q) params.set("q", q);
  const query = params.toString();
  return query ? `/ops/booking-calls?${query}` : "/ops/booking-calls";
}

const ZONE = "Asia/Kolkata";
/** The Join button shows from 15 minutes before the start until 30 minutes after the end. */
const JOIN_BEFORE_MS = 15 * 60_000;
const JOIN_AFTER_MS = 30 * 60_000;

type Row = {
  id: string;
  booking_id: string;
  student_name: string;
  student_email: string;
  student_phone: string | null;
  start_time: string;
  end_time: string | null;
  duration_minutes: number | null;
  timezone: string | null;
  meeting_url: string | null;
  host_start_url: string | null;
  status: string;
  audience: string | null;
  lead_id: string | null;
  student_id: string | null;
  mentor_id: string | null;
  source_page: string | null;
  call_from: string;
};

const when = new Intl.DateTimeFormat("en-IN", { timeZone: ZONE, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const JOIN_STYLE = { display: "inline-block", minHeight: 36, padding: "8px 14px", borderRadius: 6, background: "#ffc524", color: "#150035", fontWeight: 700, textDecoration: "none" } as const;
const STATUS: Record<string, string> = { scheduled: "Scheduled", rescheduled: "Rescheduled", cancelled: "Cancelled", completed: "Completed", no_show: "No show" };

/** Midnight to midnight in India, as UTC times. */
function todayInIndia(now: Date): { from: string; to: string } {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const from = new Date(`${day}T00:00:00+05:30`);
  return { from: from.toISOString(), to: new Date(from.getTime() + 24 * 60 * 60_000).toISOString() };
}

/**
 * The student search (name, email or phone), at most 80 characters. Characters that mean something in a PostgREST
 * filter (, ( ) * % \ and quotes) are dropped, so the words can only ever be matched, never change the filter.
 */
function searchOf(value: unknown): string {
  return (typeof value === "string" ? value : "").replace(/[,()*%\\"':]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

async function loadCalls(tab: Tab, from: From, q: string, now: Date): Promise<Row[]> {
  const admin = createSupabaseAdminClient();
  let query = admin
    .from("call_bookings")
    .select("id,booking_id,student_name,student_email,student_phone,start_time,end_time,duration_minutes,timezone,meeting_url,host_start_url,status,audience,lead_id,student_id,mentor_id,source_page,call_from")
    .limit(300);
  if (from !== "all") query = query.eq("call_from", CALL_FROM[from]);
  if (q) query = query.or(`student_name.ilike.*${q}*,student_email.ilike.*${q}*,student_phone.ilike.*${q}*`);
  const iso = now.toISOString();
  if (tab === "cancelled") query = query.eq("status", "cancelled").order("start_time", { ascending: false });
  else if (tab === "today") {
    const { from, to } = todayInIndia(now);
    query = query.neq("status", "cancelled").gte("start_time", from).lt("start_time", to).order("start_time", { ascending: true });
  } else if (tab === "past") query = query.neq("status", "cancelled").lt("start_time", iso).order("start_time", { ascending: false });
  else query = query.neq("status", "cancelled").gte("start_time", new Date(now.getTime() - JOIN_AFTER_MS).toISOString()).order("start_time", { ascending: true });
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Row[];
}

async function mentorNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data, error } = await createSupabaseAdminClient().from("staff_profiles").select("user_id,display_name").in("user_id", ids);
  if (error) {
    logServerError("booking_calls_mentors_failed", error);
    return new Map();
  }
  return new Map((data ?? []).map((row) => [row.user_id as string, (row.display_name as string) || "Mentor"]));
}

function canJoin(row: Row, now: number): boolean {
  if (row.status === "cancelled" || !(row.host_start_url || row.meeting_url)) return false;
  const start = new Date(row.start_time).getTime();
  const end = row.end_time ? new Date(row.end_time).getTime() : start + (row.duration_minutes ?? 15) * 60_000;
  return now >= start - JOIN_BEFORE_MS && now <= end + JOIN_AFTER_MS;
}

export default async function BookingCallsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; from?: string | string[]; q?: string | string[] }> }) {
  if (!(await staffWithOpsMenu("ops-booking-calls"))) notFound();
  const { tab: asked, from: askedFrom, q: askedSearch } = await searchParams;
  const q = searchOf(askedSearch);
  const tab: Tab = typeof asked === "string" && Object.hasOwn(TABS, asked) ? (asked as Tab) : "upcoming";
  const from: From = typeof askedFrom === "string" && Object.hasOwn(FROM, askedFrom) ? (askedFrom as From) : "all";
  const now = new Date();

  let rows: Row[] = [];
  let failed = false;
  try {
    rows = await loadCalls(tab, from, q, now);
  } catch (error) {
    logServerError("booking_calls_read_failed", error);
    failed = true;
  }
  const mentors = await mentorNames([...new Set(rows.flatMap((row) => (row.mentor_id ? [row.mentor_id] : [])))]);

  return (
    <main className="ops-page">
      <AdminPageHeader
        eyebrow="Super Admin · Booking Calls"
        title="Booking Calls"
        description="Quick calls, Premium journey calls, Schedule now calls, Feed appointments and scholarship calls booked through Zoho Bookings. Times are in India time (IST). Join shows from 15 minutes before a call; refresh the page to see it."
        actions={<SyncButton />}
      />
      <nav className="ops-tabs" aria-label="Calls">
        {(Object.keys(TABS) as Tab[]).map((key) => (
          <Link key={key} href={hrefOf(key, from, q)} aria-current={key === tab ? "page" : undefined}>
            {TABS[key]}
          </Link>
        ))}
      </nav>
      <nav className="ops-tabs" aria-label="Booked from">
        {(Object.keys(FROM) as From[]).map((key) => (
          <Link key={key} href={hrefOf(tab, key, q)} aria-current={key === from ? "page" : undefined}>
            {FROM[key]}
          </Link>
        ))}
      </nav>
      <BookingCallsSearch key={`${tab}-${from}`} initial={q} />
      {failed ? (
        <p className="ops-empty" role="alert">The calls could not be loaded. Refresh to try again.</p>
      ) : !rows.length ? (
        q ? (
          <p className="ops-empty">No {TABS[tab].toLowerCase()} calls match “{q}”.</p>
        ) : (
          <p className="ops-empty">No {TABS[tab].toLowerCase()} {from === "all" ? "" : `${FROM[from].toLowerCase()} `}calls. Calls appear here when someone books a slot from “Set Up a Quick Call”, “Schedule Now”, “Book Your Appointment today” (Feed) or “Book Your Free Scholarship Call”.</p>
        )
      ) : (
        <div className="ops-table-wrap">
          <table>
            <thead>
              <tr>
                <th>When (IST)</th><th>Student</th><th>From</th><th>Type</th><th>Mentor</th><th>From page</th><th>Status</th><th><span className="ops:sr-only">Join</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const mentor = row.mentor_id ? mentors.get(row.mentor_id) ?? "Mentor" : null;
                const joinUrl = row.host_start_url ?? row.meeting_url;
                return (
                  <tr key={row.id}>
                    <td data-label="When" style={{ whiteSpace: "nowrap" }}>{when.format(new Date(row.start_time))}</td>
                    <td data-label="Student">
                      <Link href={row.student_id ? `/ops/students/${row.student_id}` : `/ops/leads?type=${callPopupOf(row.call_from)}`}><strong>{row.student_name}</strong></Link>
                      <br />{row.student_email}{row.student_phone ? <><br />{row.student_phone}</> : null}
                    </td>
                    <td data-label="From">
                      <span style={{ display: "inline-block", padding: "2px 10px", borderRadius: 999, fontWeight: 600, whiteSpace: "nowrap", ...(FROM_CHIP[row.call_from] ?? FROM_CHIP["QUICK CALL"]) }}>
                        {FROM_LABEL[row.call_from] ?? row.call_from}
                      </span>
                    </td>
                    <td data-label="Type">{row.audience === "standard" ? "Logged in" : row.audience === "premium" ? "Premium" : "Not logged in"}</td>
                    <td data-label="Mentor">{mentor ?? "None"}</td>
                    <td data-label="From page" style={{ overflowWrap: "anywhere" }}>{row.source_page ?? "Unknown"}</td>
                    <td data-label="Status">{STATUS[row.status] ?? row.status}</td>
                    <td data-label="Join">
                      {joinUrl && canJoin(row, now.getTime()) ? (
                        <a style={JOIN_STYLE} href={joinUrl} target="_blank" rel="noopener noreferrer">Join</a>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
