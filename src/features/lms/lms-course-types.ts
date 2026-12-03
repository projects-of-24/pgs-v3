/** Shapes the creator editor works with (browser-safe). */

export type LmsCourseStatus = "draft" | "pending_review" | "changes_requested" | "published" | "archived";
export type LmsLessonType = "article" | "video" | "exercise" | "download";
export type LmsVersionStatus = "draft" | "pending_review" | "changes_requested" | "published" | "superseded" | "discarded";
export type LmsVideoStatus = "uploading" | "processing" | "ready" | "failed";

export const VIDEO_STATUS_LABELS: Record<LmsVideoStatus, string> = {
  uploading: "Uploading",
  processing: "Processing at VdoCipher",
  ready: "Ready",
  failed: "Failed"
};

export type LmsReviewStatus = "waiting" | "in_review" | "approved" | "changes_requested" | "withdrawn";

export const REVIEW_STATUS_LABELS: Record<LmsReviewStatus, string> = {
  waiting: "Waiting",
  in_review: "In review",
  approved: "Approved",
  changes_requested: "Changes requested",
  withdrawn: "Withdrawn"
};

/** One step of a course's review history (as OAS Review history), newest first. */
export type LmsReviewStep = { action: string; note: string | null; at: string; who: string; version_no: number };

export const REVIEW_STEP_LABELS: Record<string, string> = {
  submitted: "Submitted for review",
  withdrawn: "Request withdrawn",
  claimed: "Picked up for review",
  approved: "Approved",
  changes_requested: "Changes asked for"
};

/** The latest review of a course, as the creator sees it. */
export type LmsCourseReview = {
  status: LmsReviewStatus;
  note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};

export const COURSE_STATUS_LABELS: Record<LmsCourseStatus, string> = {
  draft: "Draft",
  pending_review: "Waiting for review",
  changes_requested: "Changes requested",
  published: "Published",
  archived: "Archived"
};

export const LESSON_TYPE_LABELS: Record<LmsLessonType, string> = {
  article: "Article",
  video: "Video",
  exercise: "Exercise",
  download: "Download"
};

export type LmsResource = {
  id: string;
  title: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  display_order: number;
};

export type LmsLesson = {
  id: string;
  section_id: string;
  title: string;
  type: LmsLessonType;
  body: string | null;
  duration_seconds: number | null;
  is_required: boolean;
  is_free_preview: boolean;
  display_order: number;
  instructions: string | null;
  /** VdoCipher video of a video lesson: null when none is attached. */
  video_status: LmsVideoStatus | null;
  files: LmsResource[];
  exercise_files: LmsResource[];
};

export type LmsSection = {
  id: string;
  title: string;
  description: string | null;
  display_order: number;
  lessons: LmsLesson[];
};

export type LmsOutcome = { id: string; outcome_text: string; display_order: number };

export type LmsCourseDetail = {
  id: string;
  title: string;
  slug: string;
  status: LmsCourseStatus;
  category_id: string | null;
  level_id: string | null;
  description: string | null;
  who_its_for: string | null;
  price: number;
  is_free: boolean;
  access_type: "lifetime" | "fixed";
  access_months: number | null;
  thumbnail_path: string | null;
  thumbnail_url: string | null;
  version_id: string;
  version_no: number;
  /** Status of the version shown (the draft when there is one). */
  version_status: LmsVersionStatus;
  /** Status of the working draft, or null when the course has no draft. */
  draft_status: LmsVersionStatus | null;
  live_version_no: number | null;
  is_published_before: boolean;
  review: LmsCourseReview | null;
  /** Every review step, newest first (empty when the reader may not see it). */
  review_history?: LmsReviewStep[];
  editable: boolean;
  updated_at: string;
  outcomes: LmsOutcome[];
  sections: LmsSection[];
  course_files: LmsResource[];
};

export type LmsCourseListRow = {
  id: string;
  title: string;
  status: LmsCourseStatus;
  category: string | null;
  level: string | null;
  lessons: number;
  draft_status: LmsVersionStatus | null;
  updated_at: string;
};

/** What the course preview shows beyond the version itself (lms_course_preview_facts). */
export type LmsPreviewFacts = {
  teacher_name: string;
  certificate: boolean;
  access: "lifetime" | "fixed";
  access_months: number | null;
};

/** One card on My courses (as OAS Teach → Courses). */
export type LmsCourseCard = {
  id: string;
  title: string;
  status: LmsCourseStatus;
  draft_status: LmsVersionStatus | null;
  category: string | null;
  level: string | null;
  lessons: number;
  price: number;
  is_free: boolean;
  thumbnail_url: string | null;
  students: number;
  sales: number;
};

export type LmsOption = { id: string; name: string };

/** One line for where a course stands, for chips and lists. */
export function courseStateLabel(course: { status: LmsCourseStatus; draft_status: LmsVersionStatus | null }): string {
  if (course.status === "archived") return "Archived";
  if (course.status !== "published") return COURSE_STATUS_LABELS[course.status];
  if (course.draft_status === "pending_review") return "Live · changes waiting for review";
  if (course.draft_status === "changes_requested") return "Live · changes requested";
  if (course.draft_status === "draft") return "Live · draft changes";
  return "Live";
}

/** Chip colour key for courseStateLabel. */
export function courseStateTone(course: { status: LmsCourseStatus; draft_status: LmsVersionStatus | null }): LmsCourseStatus {
  if (course.status === "published" && course.draft_status === "pending_review") return "pending_review";
  if (course.status === "published" && course.draft_status === "changes_requested") return "changes_requested";
  return course.status;
}
