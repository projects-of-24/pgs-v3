import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsDatabaseError } from "@/features/lms/lms-server";
import type { LmsRating, LmsRatingStats, LmsDiscussionBoard, LmsDiscussionRow, LmsDiscussionDetail, LmsWebinar, LmsWebinarSignup } from "@/features/lms/lms-community";

/** Ratings, discussions and webinars come from security definer functions that check the menu tick. */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw lmsDatabaseError(error);
  return data as T;
}

/** null when it doesn't exist or isn't this person's to see (P0002). */
async function rpcOrNull<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.code === "P0002") return null;
    throw lmsDatabaseError(error);
  }
  return data as T;
}

// ── Ratings ──
export type LmsTeachRatingOverview = LmsRatingStats & {
  to_reply: number;
  low: number;
  hidden: number;
  courses: ({ id: string; title: string } & LmsRatingStats)[];
};
export type LmsAdminRatingCounts = LmsRatingStats & {
  waiting_ratings: number;
  waiting_replies: number;
  reported: number;
  hidden: number;
  no_reply: number;
};
export type LmsRatingQueueItem = LmsRating &
  ({ kind: "rating" } | { kind: "reply"; reply_id: string; reply_text: string; reply_at: string; own: boolean });

export const loadTeachRatingOverview = () => rpc<LmsTeachRatingOverview>("lms_teach_rating_overview");
export const listTeachRatings = (view: string, courseId: string | null, sort: string) =>
  rpc<LmsRating[]>("lms_teach_rating_list", { p_view: view, p_course: courseId, p_sort: sort });
export const loadAdminRatingCounts = () => rpc<LmsAdminRatingCounts>("lms_admin_rating_counts");
export const listRatingQueue = (kind: string) => rpc<LmsRatingQueueItem[]>("lms_admin_rating_queue", { p_kind: kind });
export const listAdminRatings = (filter: string, q: string) => rpc<LmsRating[]>("lms_admin_rating_list", { p_filter: filter, p_q: q || null });

// ── Discussions ──
export type LmsDiscussionOverview = {
  all: number;
  waiting: number;
  answered: number;
  closed: number;
  courses_count: number;
  students_count: number;
  courses: { id: string; title: string }[];
  students: { id: string; name: string }[];
};
export const loadDiscussionOverview = () => rpc<LmsDiscussionOverview>("lms_teach_discussion_overview");
export const listDiscussions = (status: string, courseId: string | null, q: string, sort: string) =>
  rpc<LmsDiscussionRow[]>("lms_teach_discussion_list", { p_status: status, p_course: courseId, p_q: q || null, p_sort: sort });
export const loadDiscussionBoard = (f: { status: string; course: string; student: string; q: string; sort: string; group: string; page: number }) =>
  rpc<LmsDiscussionBoard>("lms_teach_discussion_board", {
    p_status: f.status,
    p_course: f.course || null,
    p_student: f.student || null,
    p_q: f.q || null,
    p_sort: f.sort,
    p_group: f.group || null,
    p_page: f.page
  });
export const loadDiscussion = (id: string) => rpcOrNull<LmsDiscussionDetail>("lms_teach_discussion_detail", { p_id: id });

// ── Webinars ──
export const loadTeachWebinars = () => rpc<{ webinars: LmsWebinar[]; courses: { id: string; title: string }[] }>("lms_teach_webinar_list");
export const loadAdminWebinars = (view: string) =>
  rpc<{ webinars: LmsWebinar[]; counts: Record<string, number> }>("lms_admin_webinar_list", { p_view: view });
export const listWebinarSignups = async (id: string) => (await rpcOrNull<LmsWebinarSignup[]>("lms_webinar_registrations", { p_id: id })) ?? [];

/** Ratings and reviews as OAS: course cards, the picked course's numbers, reviews 20 a page. */
export type LmsRatingCardStats = LmsRatingStats & { last_30_days: number; to_reply: number };
export type LmsRatingBoardOverview = {
  all: LmsRatingCardStats;
  needs: { no_reply: number; low: number; hidden: number };
  courses: ({ id: string; title: string } & LmsRatingCardStats)[];
};
export type LmsRatingBoardFilters = {
  view: "all" | "attention";
  course: string | null;
  q: string;
  reply: "any" | "replied" | "not_replied";
  sort: "newest" | "oldest" | "lowest" | "highest";
  page: number;
};
export const loadRatingBoardOverview = () => rpc<LmsRatingBoardOverview>("lms_teach_rating_board_overview");
export const loadRatingBoardPage = (f: LmsRatingBoardFilters) =>
  rpc<{ total: number; page: number; rows: LmsRating[] }>("lms_teach_rating_page", {
    p_view: f.view,
    p_course: f.course,
    p_q: f.q || null,
    p_reply: f.reply,
    p_sort: f.sort,
    p_page: f.page
  });

/** Admin Ratings and reviews as OAS: approvals, courses and badges, and reviews, 20 a page. */
export type LmsPagedRows<T> = { total: number; page: number; rows: T[] };
export type LmsRatingQueuePageItem = LmsRatingQueueItem & { waiting_since: string };
export type LmsAdminRatingFilters = { courses: { id: string; title: string }[]; teachers: { id: string; name: string }[] };
export type LmsAdminRatingCourse = {
  id: string;
  title: string;
  teacher_name: string;
  category_name: string | null;
  students: number;
  reported: number;
  stats: LmsRatingStats;
};
export type LmsAdminRatingTab = "approvals" | "courses" | "reviews";
export type LmsAdminRatingBoardFilters = {
  tab: LmsAdminRatingTab;
  kind: "all" | "ratings" | "replies";
  filter: "all" | "reported" | "live" | "hidden" | "rejected" | "pending";
  q: string;
  course: string | null;
  teacher: string | null;
  rating: number | null;
  page: number;
};
export const loadAdminRatingFilters = () => rpc<LmsAdminRatingFilters>("lms_admin_rating_filters");
export const loadAdminRatingQueuePage = (kind: string, course: string | null, page: number) =>
  rpc<LmsPagedRows<LmsRatingQueuePageItem>>("lms_admin_rating_queue_page", { p_kind: kind, p_course: course, p_page: page });
export const loadAdminRatingCourses = (q: string, page: number) =>
  rpc<LmsPagedRows<LmsAdminRatingCourse>>("lms_admin_rating_courses", { p_q: q || null, p_page: page });
export const loadAdminRatingListPage = (f: LmsAdminRatingBoardFilters) =>
  rpc<LmsPagedRows<LmsRating>>("lms_admin_rating_list_page", {
    p_filter: f.filter,
    p_q: f.q || null,
    p_course: f.course,
    p_teacher: f.teacher,
    p_rating: f.rating,
    p_page: f.page
  });
