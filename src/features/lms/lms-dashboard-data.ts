import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsDatabaseError } from "@/features/lms/lms-server";
import type { LmsCourseStatus, LmsVersionStatus } from "@/features/lms/lms-course-types";

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw lmsDatabaseError(error);
  return data as T;
}

export type LmsTeachDashboard = {
  name: string;
  questions_waiting: number;
  learners: number;
  completions: number;
  rating: number | null;
  ratings: number;
  changes_requested: number;
  in_review: number;
  total: number;
  courses: {
    id: string;
    title: string;
    status: LmsCourseStatus;
    draft_status: LmsVersionStatus | null;
    price: number | null;
    is_free: boolean | null;
    lessons: number;
    learners: number;
    completed: number;
  }[];
};

export const loadLmsTeachDashboard = () => rpc<LmsTeachDashboard>("lms_teach_dashboard");

export type LmsLearnerStatus = "not_started" | "learning" | "completed";

export type LmsMyStudents = {
  summary: { learners: number; enrolments: number; active_week: number; average: number; completed: number; at_risk: number };
  where: { none: number; quarter: number; half: number; three_quarters: number; almost: number; done: number };
  courses: { id: string; title: string; status: LmsCourseStatus; learners: number; average: number; completed: number }[];
  rows: {
    enrolment_id: string;
    student_id: string;
    full_name: string | null;
    pgs_code: string | null;
    course_title: string;
    course_id: string;
    source: "free" | "given" | "purchase";
    joined_at: string;
    done: number;
    total: number;
    percent: number;
    last_active: string | null;
    active: boolean;
    at_risk: boolean;
    status: LmsLearnerStatus;
  }[];
};

export const loadLmsMyStudents = (courseId: string | null, q: string) => rpc<LmsMyStudents>("lms_teach_students", { p_course: courseId, p_q: q || null });

export type LmsOverview = {
  name: string;
  tiles: {
    reviews: number | null;
    tickets: number | null;
    tickets_high: number | null;
    signatures: number | null;
    ratings: number | null;
    webinars: number | null;
  };
  month: { day: number; days: number; enrolments: number; enrolments_last: number; completion_rate: number; average_rating: number | null };
  weekly: { week: string; enrolments: number; completions: number }[];
  totals: { learners: number; creators: number; published: number; enrolments: number; ratings: number; tickets: number };
  top_courses: { id: string; title: string; creator_name: string; learners: number; completed: number; rating: number | null }[];
  categories: { name: string; learners: number }[];
};

export const loadLmsOverview = () => rpc<LmsOverview>("lms_admin_overview");

/** The LMS overview as OAS: the overview plus sign-ups, the funnel and Students (lms_admin_dashboard). */
export type LmsDashboard = Omit<LmsOverview, "month" | "weekly"> & {
  month: LmsOverview["month"] & { signups: number; signups_last: number };
  weekly: (LmsOverview["weekly"][number] & { signups: number; tickets: number | null })[];
  funnel: { signups: number; enrolled: number; started: number; completed: number; reviewed: number };
  students: number;
  tickets_metric: boolean;
};
export type LmsDashboardCourse = { id: string; title: string; teacher: string; category: string | null; students: number; completed: number; rating: number | null; ratings: number };
export type LmsDashboardTeacher = { id: string; name: string; courses: number; students: number; rating: number | null };
export const loadLmsDashboard = () => rpc<LmsDashboard>("lms_admin_dashboard");
export const loadLmsDashboardCourses = (page: number) => rpc<LmsPaged<LmsDashboardCourse>>("lms_admin_dashboard_courses", { p_page: page });
export const loadLmsDashboardTeachers = (page: number) => rpc<LmsPaged<LmsDashboardTeacher>>("lms_admin_dashboard_teachers", { p_page: page });

/** "▲ 40% vs the same days last month" (as OAS). */
export function monthChange(now: number, before: number): string {
  if (!before) return now ? "▲ new this month" : "Same as last month";
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return "Same as last month";
  return `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs the same days last month`;
}

/** My students as OAS: the overview, each course's numbers and each enrolment (20 a page). */
export type LmsJoinedBy = "purchase" | "free" | "given";

export type LmsStudentsOverview = {
  students: number;
  enrolments: number;
  active_week: number;
  average_progress: number;
  completed: number;
  at_risk: number;
  watch_minutes: number;
  rating: { average: number | null; count: number };
  where: { none: number; quarter: number; half: number; three_quarters: number; almost: number; done: number };
  joined: Record<LmsJoinedBy, number>;
  weeks: { week: string; count: number }[];
  courses: { id: string; title: string }[];
};

export type LmsStudentsCourseRow = {
  id: string;
  title: string;
  students: number;
  active_7d: number;
  avg_progress: number | null;
  completed: number;
  at_risk: number;
  questions: number;
  rating: number | null;
};

export type LmsStudentRow = {
  id: string;
  student_id: string;
  name: string;
  pgs_code: string | null;
  course_id: string;
  course_title: string;
  source: LmsJoinedBy;
  joined_at: string;
  active: boolean;
  at_risk: boolean;
  status: LmsLearnerStatus;
  percent: number;
  done: number;
  required: number;
  last_active: string | null;
  completed_at: string | null;
  watch_minutes: number;
  posts: number;
  review: { rating: number; status: string } | null;
  next_lesson: string | null;
};

export type LmsPaged<T> = { total: number; page: number; rows: T[] };

export type LmsStudentsFilters = { q: string; course: string | null; joined: LmsJoinedBy | null; sort: "joined" | "active" | "name"; page: number };

export const loadLmsStudentsOverview = () => rpc<LmsStudentsOverview>("lms_teach_students_overview");
export const loadLmsStudentsCourses = (page: number) => rpc<LmsPaged<LmsStudentsCourseRow>>("lms_teach_students_courses", { p_page: page });
export const loadLmsStudentsList = (f: LmsStudentsFilters) =>
  rpc<LmsPaged<LmsStudentRow>>("lms_teach_students_list", { p_q: f.q || null, p_course: f.course, p_joined: f.joined, p_sort: f.sort, p_page: f.page });
