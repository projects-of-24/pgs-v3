import type { LmsCourseDetail } from "@/features/lms/lms-course-types";
import type { CourseTemplate } from "@/features/lms/lms-template";

export type ChecklistItem = {
  key: string;
  label: string;
  ok: boolean;
  /** What to do, shown when not ok. */
  hint?: string;
};

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * The live "ready for review" checklist: the course against the Course template (OAS rules).
 * Phase 3 runs the same rules on submit.
 */
export function courseChecklist(course: LmsCourseDetail, template: CourseTemplate): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const lessons = course.sections.flatMap((section) => section.lessons);
  const descriptionLength = (course.description ?? "").trim().length;
  const outcomes = course.outcomes.length;
  const sectionsWithLessons = course.sections.filter((section) => section.lessons.length > 0).length;
  const requiredLessons = lessons.filter((lesson) => lesson.is_required).length;
  const fileCount =
    course.course_files.length + lessons.reduce((sum, lesson) => sum + lesson.files.length + lesson.exercise_files.length, 0);

  items.push({ key: "category", label: "Category chosen", ok: Boolean(course.category_id), hint: "Pick a category on Details." });
  items.push({ key: "level", label: "Level chosen", ok: Boolean(course.level_id), hint: "Pick a level on Details." });

  if (template.description_min_chars > 0) {
    items.push({
      key: "description",
      label: `Description of at least ${template.description_min_chars} characters`,
      ok: descriptionLength >= template.description_min_chars,
      hint: `${descriptionLength} of ${template.description_min_chars} so far.`
    });
  }

  items.push({
    key: "outcomes",
    label:
      template.outcomes_min === template.outcomes_max
        ? `${plural(template.outcomes_min, "\"What you'll learn\" point")}`
        : `${template.outcomes_min} to ${template.outcomes_max} "What you'll learn" points`,
    ok: outcomes >= template.outcomes_min && outcomes <= template.outcomes_max,
    hint: `${outcomes} added.`
  });

  if (template.who_its_for_required) {
    items.push({ key: "who", label: "\"Who it's for\" filled in", ok: Boolean(course.who_its_for?.trim()), hint: "Add it on Details." });
  }
  if (template.thumbnail_required) {
    items.push({ key: "thumbnail", label: "Thumbnail added", ok: Boolean(course.thumbnail_path), hint: "Upload one on Details." });
  }

  items.push({
    key: "sections",
    label: `At least ${plural(template.min_sections, "section")} with lessons`,
    ok: sectionsWithLessons >= template.min_sections,
    hint: `${sectionsWithLessons} so far.`
  });
  items.push({
    key: "lessons",
    label: `At least ${plural(template.min_lessons, "lesson")}`,
    ok: lessons.length >= template.min_lessons,
    hint: `${lessons.length} so far.`
  });
  if (template.required_lessons > 0) {
    items.push({
      key: "required",
      label: `At least ${plural(template.required_lessons, "required lesson")}`,
      ok: requiredLessons >= template.required_lessons,
      hint: `${requiredLessons} marked required.`
    });
  }
  if (template.free_preview_required) {
    items.push({
      key: "preview",
      label: "A free preview lesson",
      ok: lessons.some((lesson) => lesson.is_free_preview),
      hint: "Tick \"Free preview\" on one lesson."
    });
  }
  if (template.exercises_required) {
    // As OAS: every section has at least one lesson with an exercise.
    const missingExercise = course.sections.filter((section) => !section.lessons.some((lesson) => lesson.instructions?.trim()));
    items.push({
      key: "exercise",
      label: "Every section has a lesson with an exercise",
      ok: course.sections.length > 0 && missingExercise.length === 0,
      hint: missingExercise.length
        ? `Add an exercise to a lesson in ${missingExercise.slice(0, 3).map((section) => `"${section.title}"`).join(", ")}${missingExercise.length > 3 ? "…" : ""}.`
        : undefined
    });
  }
  if (template.downloads_required) {
    items.push({ key: "downloads", label: "A downloadable file", ok: fileCount > 0, hint: "Upload a file to the course or a lesson." });
  }

  const empty = lessons.filter(
    (lesson) =>
      (lesson.type === "article" && !lesson.body?.trim()) ||
      (lesson.type === "download" && lesson.files.length === 0) ||
      (lesson.type === "exercise" && !lesson.instructions?.trim())
  );
  items.push({
    key: "content",
    label: "Every lesson has its content",
    ok: empty.length === 0,
    // Say what each lesson still needs: notes for learners don't count as a lesson's content.
    hint: empty.length
      ? `${empty
          .slice(0, 3)
          .map((lesson) => `"${lesson.title}" ${lesson.type === "article" ? "needs its text" : lesson.type === "download" ? "needs a file in Files to download" : 'needs "What should students do?"'}`)
          .join("; ")}${empty.length > 3 ? "; and more" : ""}.`
      : undefined
  });

  const videosNotReady = lessons.filter((lesson) => lesson.type === "video" && lesson.video_status !== "ready");
  if (lessons.some((lesson) => lesson.type === "video")) {
    items.push({
      key: "video",
      label: "Every video lesson has a ready video",
      ok: videosNotReady.length === 0,
      hint: videosNotReady.length
        ? `Waiting on: ${videosNotReady.slice(0, 3).map((lesson) => `"${lesson.title}"`).join(", ")}${videosNotReady.length > 3 ? "…" : ""}`
        : undefined
    });
  }

  if (course.is_free) {
    items.push({
      key: "price",
      label: "Free courses are allowed",
      ok: template.free_courses_allowed,
      hint: "The course template doesn't allow free courses. Set a price."
    });
  } else {
    items.push({
      key: "price",
      label: `Price of at least ₹${template.minimum_price}`,
      ok: course.price >= template.minimum_price,
      hint: `Now ₹${course.price}.`
    });
  }

  return items;
}

export function checklistDone(items: ChecklistItem[]): number {
  return items.filter((item) => item.ok).length;
}
