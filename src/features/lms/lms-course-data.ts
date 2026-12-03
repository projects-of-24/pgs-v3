import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LmsHttpError } from "@/features/lms/lms-server";
import { LMS_BUCKETS } from "@/features/lms/lms-files";
import type {
  LmsCourseCard,
  LmsCourseDetail,
  LmsCourseListRow,
  LmsCourseReview,
  LmsVersionStatus,
  LmsVideoStatus,
  LmsCourseStatus,
  LmsLesson,
  LmsLessonType,
  LmsOption,
  LmsPreviewFacts,
  LmsReviewStep,
  LmsResource
} from "@/features/lms/lms-course-types";

const THUMBNAIL_URL_SECONDS = 60 * 60;

type Row = Record<string, unknown>;

/** The signed-in creator's courses (RLS: own courses only). */
export async function listMyLmsCourses(userId: string): Promise<LmsCourseListRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("lms_courses")
    .select("id,title,status,updated_at,draft_version_id,current_version_id,lms_categories(name),lms_levels(name),draft:lms_course_versions!lms_courses_draft_version_fk(status)")
    .eq("creator_id", userId)
    .eq("is_deleted", false)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) throw new LmsHttpError(400, "Unable to load your courses.");
  const rows = (data ?? []) as Row[];
  const versionIds = rows.map((row) => (row.draft_version_id ?? row.current_version_id) as string).filter(Boolean);
  const counts = new Map<string, number>();
  if (versionIds.length) {
    const { data: lessons } = await supabase
      .from("lms_lessons")
      .select("course_version_id")
      .in("course_version_id", versionIds)
      .eq("is_deleted", false);
    for (const lesson of (lessons ?? []) as Row[]) {
      const key = String(lesson.course_version_id);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const one = (value: unknown) => (Array.isArray(value) ? value[0] : value) as { name?: string } | null | undefined;
  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    status: row.status as LmsCourseStatus,
    category: one(row.lms_categories)?.name ?? null,
    level: one(row.lms_levels)?.name ?? null,
    lessons: counts.get(String(row.draft_version_id ?? row.current_version_id)) ?? 0,
    draft_status: ((one(row.draft) as { status?: string } | null | undefined)?.status ?? null) as LmsVersionStatus | null,
    updated_at: String(row.updated_at)
  }));
}

/** My courses as cards, newest first, with a signed link for each thumbnail. */
/** Teacher name, access and certificate for the preview's hero and "This course includes". */
export async function loadLmsPreviewFacts(courseId: string): Promise<LmsPreviewFacts | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("lms_course_preview_facts", { p_course: courseId });
  if (error || !data) return null;
  const row = data as Row;
  return {
    teacher_name: String(row.teacher_name ?? "the teacher"),
    certificate: Boolean(row.certificate),
    access: row.access === "fixed" ? "fixed" : "lifetime",
    access_months: row.access_months == null ? null : Number(row.access_months)
  };
}

/** Whether course creation (New course, Duplicate) is locked for the caller (LMS Admin → Teachers). */
export async function loadMyLmsCreationLock(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("lms_teach_my_locks");
  if (error) return false;
  return Boolean((data as { creation?: boolean } | null)?.creation);
}

export async function listMyLmsCourseCards(): Promise<LmsCourseCard[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("lms_teach_course_cards");
  if (error) throw new LmsHttpError(400, "Unable to load your courses.");
  const rows = (data ?? []) as Row[];
  const paths = rows.map((row) => row.thumbnail_path).filter((path): path is string => typeof path === "string" && path.length > 0);
  const urls = new Map<string, string>();
  if (paths.length) {
    const signed = await createSupabaseAdminClient().storage.from(LMS_BUCKETS.thumbnail).createSignedUrls(paths, THUMBNAIL_URL_SECONDS);
    for (const item of signed.data ?? []) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    status: row.status as LmsCourseStatus,
    draft_status: (row.draft_status ?? null) as LmsVersionStatus | null,
    category: (row.category as string | null) ?? null,
    level: (row.level as string | null) ?? null,
    lessons: Number(row.lessons ?? 0),
    price: Number(row.price ?? 0),
    is_free: Boolean(row.is_free),
    thumbnail_url: typeof row.thumbnail_path === "string" ? (urls.get(row.thumbnail_path) ?? null) : null,
    students: Number(row.students ?? 0),
    sales: Number(row.sales ?? 0)
  }));
}

/** Options for the course form: shown categories (plus the course's own, even if hidden now) and levels. */
export async function loadLmsCourseOptions(keepCategoryId?: string | null): Promise<{ categories: LmsOption[]; levels: LmsOption[] }> {
  const supabase = await createSupabaseServerClient();
  const [categories, levels] = await Promise.all([
    supabase.from("lms_categories").select("id,name,is_hidden").eq("is_deleted", false).order("position"),
    supabase.from("lms_levels").select("id,name").eq("is_deleted", false).order("position")
  ]);
  return {
    categories: ((categories.data ?? []) as Row[])
      .filter((row) => !row.is_hidden || row.id === keepCategoryId)
      .map((row) => ({ id: String(row.id), name: String(row.name) + (row.is_hidden ? " (hidden)" : "") })),
    levels: ((levels.data ?? []) as Row[]).map((row) => ({ id: String(row.id), name: String(row.name) }))
  };
}

function toResource(row: Row): LmsResource {
  return {
    id: String(row.id),
    title: String(row.title),
    file_name: String(row.file_name),
    mime_type: String(row.mime_type),
    size_bytes: Number(row.size_bytes),
    display_order: Number(row.display_order)
  };
}

const byOrder = <T extends { display_order: number }>(a: T, b: T) => a.display_order - b.display_order;

/**
 * One course with everything the editor needs, read through RLS. Returns null when the caller
 * may not read it (another creator's course looks the same as a missing one).
 */
export async function loadLmsCourseDetail(courseId: string, options: { versionId?: string; live?: boolean } = {}): Promise<LmsCourseDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data: course } = await supabase
    .from("lms_courses")
    .select("id,slug,status,category_id,level_id,access_type,access_months,thumbnail_path,draft_version_id,current_version_id,updated_at")
    .eq("id", courseId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!course) return null;
  const c = course as Row;
  const draftId = (c.draft_version_id as string | null) ?? null;
  const liveId = (c.current_version_id as string | null) ?? null;
  const versionId = options.versionId ?? (options.live ? liveId ?? draftId : draftId ?? liveId);
  if (!versionId) return null;

  const [version, outcomes, sections, lessons, exercises, resources] = await Promise.all([
    supabase
      .from("lms_course_versions")
      .select("id,course_id,version_no,status,title,description,who_its_for,price,is_free")
      .eq("id", versionId)
      .eq("course_id", courseId)
      .maybeSingle(),
    supabase.from("lms_course_outcomes").select("id,outcome_text,display_order").eq("course_version_id", versionId).eq("is_deleted", false),
    supabase.from("lms_sections").select("id,title,description,display_order").eq("course_version_id", versionId).eq("is_deleted", false),
    supabase
      .from("lms_lessons")
      .select("id,section_id,title,body,duration_seconds,is_required,is_free_preview,display_order,video_id,video_status,lms_lesson_types(key)")
      .eq("course_version_id", versionId)
      .eq("is_deleted", false),
    supabase.from("lms_exercises").select("id,lesson_id,instructions").eq("course_version_id", versionId).eq("is_deleted", false),
    supabase
      .from("lms_resources")
      .select("id,lesson_id,exercise_id,resource_type,title,file_name,mime_type,size_bytes,display_order")
      .eq("course_version_id", versionId)
      .eq("is_deleted", false)
  ]);
  if (!version.data) return null;
  const v = version.data as Row;

  const [draftRow, liveRow, reviewRow, historyRows] = await Promise.all([
    draftId ? supabase.from("lms_course_versions").select("status").eq("id", draftId).maybeSingle() : Promise.resolve({ data: null }),
    liveId ? supabase.from("lms_course_versions").select("version_no").eq("id", liveId).maybeSingle() : Promise.resolve({ data: null }),
    supabase
      .from("lms_review_queue")
      .select("status,note,submitted_at,reviewed_at")
      .eq("course_id", courseId)
      .eq("is_deleted", false)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Review history (as OAS); empty for anyone not allowed to read it.
    supabase.rpc("lms_course_review_history", { p_course: courseId })
  ]);
  const draftStatus = ((draftRow.data as Row | null)?.status ?? null) as LmsVersionStatus | null;
  const liveVersionNo = (liveRow.data as Row | null)?.version_no;
  const review = (reviewRow.data as LmsCourseReview | null) ?? null;
  const reviewHistory: LmsReviewStep[] = historyRows.error
    ? []
    : ((historyRows.data ?? []) as Row[]).map((row) => ({
        action: String(row.action),
        note: typeof row.note === "string" ? row.note : null,
        at: String(row.at),
        who: String(row.who ?? "Unknown"),
        version_no: Number(row.version_no)
      }));

  const exerciseByLesson = new Map<string, Row>();
  const lessonByExercise = new Map<string, string>();
  for (const row of (exercises.data ?? []) as Row[]) {
    exerciseByLesson.set(String(row.lesson_id), row);
    lessonByExercise.set(String(row.id), String(row.lesson_id));
  }
  const resourceRows = (resources.data ?? []) as Row[];
  const filesFor = (lessonId: string, kind: "lesson" | "exercise") =>
    resourceRows
      .filter((row) =>
        kind === "lesson"
          ? row.resource_type === "lesson" && row.lesson_id === lessonId
          : row.resource_type === "exercise" && lessonByExercise.get(String(row.exercise_id)) === lessonId
      )
      .map(toResource)
      .sort(byOrder);

  const lessonList: LmsLesson[] = ((lessons.data ?? []) as Row[]).map((row) => {
    const type = ((Array.isArray(row.lms_lesson_types) ? row.lms_lesson_types[0] : row.lms_lesson_types) as { key?: string } | null)?.key;
    const id = String(row.id);
    return {
      id,
      section_id: String(row.section_id),
      title: String(row.title),
      type: (type ?? "article") as LmsLessonType,
      body: (row.body as string | null) ?? null,
      duration_seconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
      is_required: Boolean(row.is_required),
      is_free_preview: Boolean(row.is_free_preview),
      display_order: Number(row.display_order),
      instructions: (exerciseByLesson.get(id)?.instructions as string | null | undefined) ?? null,
      video_status: row.video_id ? ((row.video_status as LmsVideoStatus | null) ?? "uploading") : null,
      files: filesFor(id, "lesson"),
      exercise_files: filesFor(id, "exercise")
    };
  });

  let thumbnailUrl: string | null = null;
  if (c.thumbnail_path) {
    const signed = await createSupabaseAdminClient()
      .storage.from(LMS_BUCKETS.thumbnail)
      .createSignedUrl(String(c.thumbnail_path), THUMBNAIL_URL_SECONDS);
    thumbnailUrl = signed.data?.signedUrl ?? null;
  }

  const status = c.status as LmsCourseStatus;
  return {
    id: String(c.id),
    title: String(v.title),
    slug: String(c.slug),
    status,
    category_id: (c.category_id as string | null) ?? null,
    level_id: (c.level_id as string | null) ?? null,
    description: (v.description as string | null) ?? null,
    who_its_for: (v.who_its_for as string | null) ?? null,
    price: Number(v.price),
    is_free: Boolean(v.is_free),
    access_type: c.access_type === "fixed" ? "fixed" : "lifetime",
    access_months: c.access_months === null ? null : Number(c.access_months),
    thumbnail_path: (c.thumbnail_path as string | null) ?? null,
    thumbnail_url: thumbnailUrl,
    version_id: versionId,
    version_no: Number(v.version_no),
    version_status: v.status as LmsVersionStatus,
    draft_status: draftStatus,
    live_version_no: liveVersionNo === undefined || liveVersionNo === null ? null : Number(liveVersionNo),
    is_published_before: Boolean(c.current_version_id),
    review,
    review_history: reviewHistory,
    editable:
      versionId === draftId && status !== "archived" && (draftStatus === "draft" || draftStatus === "changes_requested"),
    updated_at: String(c.updated_at),
    outcomes: ((outcomes.data ?? []) as Row[])
      .map((row) => ({ id: String(row.id), outcome_text: String(row.outcome_text), display_order: Number(row.display_order) }))
      .sort(byOrder),
    sections: ((sections.data ?? []) as Row[])
      .map((row) => {
        const id = String(row.id);
        return {
          id,
          title: String(row.title),
          description: (row.description as string | null) ?? null,
          display_order: Number(row.display_order),
          lessons: lessonList.filter((lesson) => lesson.section_id === id).sort(byOrder)
        };
      })
      .sort(byOrder),
    course_files: resourceRows.filter((row) => row.resource_type === "course").map(toResource).sort(byOrder)
  };
}

/** Deletes stored objects after the database said so. "thumb:" paths are thumbnails. Never throws. */
export async function removeLmsObjects(paths: unknown): Promise<void> {
  if (!Array.isArray(paths)) return;
  const thumbs: string[] = [];
  const files: string[] = [];
  for (const path of paths) {
    if (typeof path !== "string" || !path) continue;
    if (path.startsWith("thumb:")) thumbs.push(path.slice(6));
    else files.push(path);
  }
  const storage = createSupabaseAdminClient().storage;
  await Promise.all([
    thumbs.length ? storage.from(LMS_BUCKETS.thumbnail).remove(thumbs) : null,
    files.length ? storage.from(LMS_BUCKETS.file).remove(files) : null
  ]).catch(() => undefined);
}

/** True when the course exists and belongs to this creator (the creator screens show own courses only). */
export async function isMyLmsCourse(courseId: string, userId: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("lms_courses")
    .select("id")
    .eq("id", courseId)
    .eq("creator_id", userId)
    .eq("is_deleted", false)
    .maybeSingle();
  return Boolean(data);
}

/**
 * After Duplicate: copies the source course's thumbnail into the copy's own folder and sets it
 * (thumbnails are never shared, since removing one deletes the stored file). Never throws: the
 * copy simply has no thumbnail if this fails.
 */
export async function copyLmsThumbnail(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, fromCourse: string, toCourse: string): Promise<void> {
  try {
    const [{ data: source }, { data: target }] = await Promise.all([
      supabase.from("lms_courses").select("thumbnail_path").eq("id", fromCourse).maybeSingle(),
      supabase.from("lms_courses").select("draft_version_id").eq("id", toCourse).maybeSingle()
    ]);
    const from = source?.thumbnail_path as string | null | undefined;
    const version = target?.draft_version_id as string | null | undefined;
    if (!from || !version) return;
    const ext = /\.([a-z0-9]{2,5})$/i.exec(from)?.[1]?.toLowerCase() ?? "jpg";
    const to = `${toCourse}/${version}/${crypto.randomUUID()}.${ext}`;
    const storage = createSupabaseAdminClient().storage.from(LMS_BUCKETS.thumbnail);
    const copied = await storage.copy(from, to);
    if (copied.error) return;
    const { error } = await supabase.rpc("lms_teach_course_set_thumbnail", { p_course: toCourse, p_path: to });
    if (error) await storage.remove([to]);
  } catch {
    // The copy keeps no thumbnail.
  }
}
