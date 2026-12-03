import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsDatabaseError } from "@/features/lms/lms-server";

/** Support tickets and the audit log come from security definer functions that check the menu tick. */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw lmsDatabaseError(error);
  return (data ?? []) as T;
}

export const TICKET_STATUSES = ["open", "in_progress", "resolved", "closed"] as const;
export type LmsTicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ["low", "normal", "high"] as const;
export type LmsTicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_STATUS_LABELS: Record<LmsTicketStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  resolved: "Resolved",
  closed: "Closed"
};
export const TICKET_PRIORITY_LABELS: Record<LmsTicketPriority, string> = { low: "Low", normal: "Normal", high: "High" };

/** Chip class suffix for a ticket status (reuses the review chip colours). */
export function ticketChip(status: LmsTicketStatus): string {
  if (status === "open") return "review-waiting";
  if (status === "in_progress") return "review-in_review";
  if (status === "resolved") return "ok";
  return "muted";
}

export type LmsMyTicketRow = {
  id: string;
  number: number;
  subject: string;
  course_title: string | null;
  status: LmsTicketStatus;
  priority: LmsTicketPriority;
  created_at: string;
  updated_at: string;
  last_from: "creator" | "admin" | null;
  replies: number;
};

export type LmsDeskTicketRow = {
  id: string;
  number: number;
  subject: string;
  creator_name: string;
  course_title: string | null;
  status: LmsTicketStatus;
  priority: LmsTicketPriority;
  assigned_name: string | null;
  created_at: string;
  updated_at: string;
  last_from: "creator" | "admin" | null;
};

export type LmsTicketDetail = {
  id: string;
  number: number;
  subject: string;
  details: string;
  status: LmsTicketStatus;
  priority: LmsTicketPriority;
  created_at: string;
  updated_at: string;
  creator_id: string;
  creator_name: string;
  creator_email: string | null;
  course_id: string | null;
  course_title: string | null;
  assigned_to: string | null;
  assigned_name: string | null;
  is_mine: boolean;
  messages: { id: string; sender_kind: "creator" | "admin"; sender_name: string; body: string; at: string }[];
};

export type LmsAuditRow = {
  id: string;
  created_at: string;
  actor_name: string;
  actor_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string;
};

export const listMyLmsTickets = () => rpc<LmsMyTicketRow[]>("lms_teach_ticket_list");
export const listDeskLmsTickets = (view: "open" | "done" | "all", q: string) => rpc<LmsDeskTicketRow[]>("lms_admin_ticket_list", { p_view: view, p_q: q || null });
export const listLmsAudit = (q: string, area: string, before: string | null) =>
  rpc<LmsAuditRow[]>("lms_admin_audit_list", { p_q: q || null, p_area: area || null, p_before: before });

/** null when the ticket doesn't exist or isn't this person's to see. */
export async function loadLmsTicket(id: string): Promise<LmsTicketDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("lms_ticket_detail", { p_ticket: id });
  if (error) {
    if (error.code === "P0002") return null;
    throw lmsDatabaseError(error);
  }
  return data as LmsTicketDetail;
}

/** The creator's own courses, for "Which course is this about?". Empty without the My courses menu. */
export async function listMyCourseChoices(userId: string): Promise<{ id: string; title: string }[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("lms_courses")
    .select("id,title")
    .eq("creator_id", userId)
    .eq("is_deleted", false)
    .order("title")
    .limit(500);
  if (error) return [];
  return (data ?? []) as { id: string; title: string }[];
}

/** Filters of the audit log; each covers one or more action areas (the part after "lms."). */
export const LMS_AUDIT_AREAS = [
  { key: "content", label: "Course content", areas: "course,section,lesson,outcome,exercise,file" },
  { key: "review", label: "Reviews", areas: "review" },
  { key: "access", label: "Course access", areas: "access" },
  { key: "video", label: "Videos", areas: "video" },
  { key: "support", label: "Support", areas: "support" },
  { key: "ratings", label: "Ratings", areas: "rating" },
  { key: "discussions", label: "Discussions", areas: "discussion" },
  { key: "webinars", label: "Webinars", areas: "webinar" },
  { key: "setup", label: "Categories and template", areas: "category,level,course_template" }
] as const;
