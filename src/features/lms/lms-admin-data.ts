import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsDatabaseError } from "@/features/lms/lms-server";
import type { LmsCourseStatus, LmsReviewStatus, LmsVersionStatus } from "@/features/lms/lms-course-types";

/** Admin lists come from security definer functions that check the LMS menu tick themselves. */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw lmsDatabaseError(error);
  return (data ?? []) as T;
}

export type LmsReviewRow = {
  review_id: string;
  course_id: string;
  course_title: string;
  creator_name: string;
  version_no: number;
  is_update: boolean;
  status: LmsReviewStatus;
  submitted_at: string;
  reviewer_name: string | null;
  reviewed_at: string | null;
  note: string | null;
};

export type LmsReviewDetail = {
  id: string;
  course_id: string;
  version_id: string;
  version_no: number;
  status: LmsReviewStatus;
  note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  creator_id: string;
  creator_name: string;
  reviewer_id: string | null;
  reviewer_name: string | null;
  is_update: boolean;
  history: { action: string; note: string | null; at: string; by: string }[];
};

export type LmsAdminCourseRow = {
  course_id: string;
  title: string;
  creator_name: string;
  status: LmsCourseStatus;
  category: string | null;
  level: string | null;
  live_version_no: number | null;
  draft_status: LmsVersionStatus | null;
  learners: number;
  updated_at: string;
};

export type LmsCreatorRow = {
  user_id: string;
  display_name: string;
  email: string | null;
  staff_status: string;
  has_menu: boolean;
  drafts: number;
  in_review: number;
  published: number;
  archived: number;
  learners: number;
};

export type LmsLearnerRow = {
  student_id: string;
  full_name: string;
  pgs_code: string | null;
  email: string | null;
  courses: number;
  completed: number;
  last_enrolled_at: string;
};

export type LmsEnrolmentRow = {
  enrolment_id: string;
  student_id: string;
  full_name: string;
  pgs_code: string | null;
  email: string | null;
  course_id: string;
  course_title: string;
  source: "free" | "given" | "purchase";
  reason: string | null;
  given_by_name: string | null;
  created_at: string;
  access_ends_at: string | null;
  completed_at: string | null;
};

export type LmsStudentHit = { student_id: string; full_name: string; pgs_code: string | null; email: string | null };
export type LmsPublishedCourse = { course_id: string; title: string; creator_name: string };

const numbers = <T extends Record<string, unknown>>(rows: T[], keys: (keyof T)[]): T[] =>
  rows.map((row) => {
    const copy = { ...row };
    for (const key of keys) copy[key] = Number(row[key] ?? 0) as T[keyof T];
    return copy;
  });

export async function listLmsReviews(view: "open" | "closed"): Promise<LmsReviewRow[]> {
  return rpc<LmsReviewRow[]>("lms_admin_review_list", { p_view: view });
}

export async function loadLmsReviewDetail(id: string): Promise<LmsReviewDetail | null> {
  try {
    return await rpc<LmsReviewDetail>("lms_admin_review_detail", { p_review: id });
  } catch {
    return null;
  }
}

export async function listLmsAdminCourses(query: string, status: string): Promise<LmsAdminCourseRow[]> {
  const rows = await rpc<LmsAdminCourseRow[]>("lms_admin_course_list", { p_query: query, p_status: status });
  return numbers(rows, ["learners"]);
}

export async function listLmsCreators(): Promise<LmsCreatorRow[]> {
  const rows = await rpc<LmsCreatorRow[]>("lms_admin_creator_list");
  return numbers(rows, ["drafts", "in_review", "published", "archived", "learners"]);
}

export async function listLmsLearners(query: string): Promise<LmsLearnerRow[]> {
  const rows = await rpc<LmsLearnerRow[]>("lms_admin_learner_list", { p_query: query });
  return numbers(rows, ["courses", "completed"]);
}

export async function listLmsEnrolments(query: string, courseId: string | null): Promise<LmsEnrolmentRow[]> {
  return rpc<LmsEnrolmentRow[]>("lms_admin_enrolment_list", { p_query: query, p_course: courseId });
}

export async function searchLmsStudents(query: string): Promise<LmsStudentHit[]> {
  return rpc<LmsStudentHit[]>("lms_admin_student_search", { p_query: query });
}

export async function listLmsPublishedCourses(): Promise<LmsPublishedCourse[]> {
  return rpc<LmsPublishedCourse[]>("lms_admin_published_courses");
}

/** Search text from a page's ?q=, trimmed and capped. */
export function searchParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").trim().slice(0, 100);
}

/** Teachers and Students (as OAS People): one row per person with support person and locks. */
export type LmsPersonKind = "teacher" | "student";
export type LmsPersonRow = {
  id: string;
  name: string;
  email: string | null;
  /** Teachers: staff status. */
  status?: string;
  joined_at?: string | null;
  pgs_code?: string | null;
  last_active?: string | null;
  support_id: string | null;
  courses: number;
  locks: Record<string, boolean>;
};
export type LmsPeoplePage = {
  total: number;
  page: number;
  can_edit: boolean;
  support: { id: string; name: string }[];
  rows: LmsPersonRow[];
};

export async function loadLmsPeoplePage(kind: LmsPersonKind, query: string, page: number): Promise<LmsPeoplePage> {
  const data = await rpc<LmsPeoplePage>(kind === "teacher" ? "lms_admin_teacher_page" : "lms_admin_student_page", { p_q: query, p_page: page });
  return { ...data, rows: (data.rows ?? []).map((row) => ({ ...row, courses: Number(row.courses) })) };
}

/** ?page= as a whole number from 1. */
export function pageParam(value: string | string[] | undefined): number {
  const n = Number.parseInt((Array.isArray(value) ? value[0] : value) ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000) : 1;
}

/** Course management as OAS: tiles, filters and every course, 20 a page. */
export type LmsCourseBoardRow = {
  id: string;
  title: string;
  status: LmsCourseStatus;
  draft_status: LmsVersionStatus | null;
  is_free: boolean;
  price: number;
  teacher_name: string;
  category_name: string | null;
  level_name: string | null;
  version: number | null;
  submitted_at: string | null;
  updated_at: string;
  lesson_count: number;
  students: number;
  avg_progress: number | null;
  rating: { average: number | null; count: number };
};
type Named = { id: string; name: string };
export type LmsCourseBoard = {
  overview: {
    courses: number;
    live: number;
    in_review: number;
    draft: number;
    archived: number;
    teachers: number;
    active_students: number;
    average_progress: number | null;
    teacher_options: Named[];
    categories: Named[];
    levels: Named[];
  };
  total: number;
  page: number;
  rows: LmsCourseBoardRow[];
};
export type LmsCourseBoardFilters = {
  q: string;
  price: "" | "free" | "paid";
  status: "" | "published" | "pending_review" | "changes_requested" | "draft" | "archived";
  teacher: string | null;
  category: string | null;
  level: string | null;
  sort: "newest" | "updated" | "title";
  page: number;
};
export const loadLmsCourseBoard = (f: LmsCourseBoardFilters) =>
  rpc<LmsCourseBoard>("lms_admin_course_board", {
    p_q: f.q || null,
    p_price: f.price || null,
    p_status: f.status || null,
    p_teacher: f.teacher,
    p_category: f.category,
    p_level: f.level,
    p_sort: f.sort,
    p_page: f.page
  });

export type LmsCourseLearning = {
  students: number;
  active_7d: number;
  avg_progress: number | null;
  completed: number;
  rating: { average: number | null; count: number };
  who: { id: string; name: string; pgs_code: string | null; percent: number; last_active: string | null; status: "completed" | "learning" | "not_started" }[];
  recent: { name: string; lesson: string; status: string; at: string }[];
  lessons: { id: string; title: string; finished: number }[];
};

/** Course access as OAS: who has which course, how, and how far they are, 20 a page. */
export type LmsAccessRow = {
  id: string;
  student_name: string;
  pgs_code: string | null;
  student_email: string | null;
  course_title: string;
  teacher_name: string;
  source: "free" | "given" | "purchase";
  reason: string | null;
  given_by_name: string | null;
  created_at: string;
  access_ends_at: string | null;
  expired: boolean;
  percent: number;
  done: number;
  required: number;
  started: boolean;
};
export const loadLmsAccessPage = (q: string, page: number) =>
  rpc<{ total: number; page: number; rows: LmsAccessRow[] }>("lms_admin_access_page", { p_q: q || null, p_page: page });
