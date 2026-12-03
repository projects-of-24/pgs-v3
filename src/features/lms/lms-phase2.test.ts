import { describe, expect, it } from "vitest";
import { checklistDone, courseChecklist } from "@/features/lms/lms-checklist";
import type { LmsCourseDetail, LmsLesson } from "@/features/lms/lms-course-types";
import {
  checkLmsUploadRequest,
  formatBytes,
  lmsMimeForFileName,
  lmsSignatureMatches,
  safeLmsFileName,
  storageNamePart
} from "@/features/lms/lms-files";
import type { CourseTemplate } from "@/features/lms/lms-template";

const template: CourseTemplate = {
  name: "Default",
  description_min_chars: 20,
  outcomes_min: 2,
  outcomes_max: 4,
  who_its_for_required: true,
  thumbnail_required: true,
  default_sections: [],
  min_sections: 1,
  min_lessons: 2,
  required_lessons: 1,
  free_preview_required: true,
  exercises_required: true,
  downloads_required: true,
  free_courses_allowed: false,
  minimum_price: 499,
  approval_mode: "any_approver",
  review_frequency: "first_publish_only"
};

function lesson(values: Partial<LmsLesson>): LmsLesson {
  return {
    id: crypto.randomUUID(),
    section_id: "s1",
    title: "Lesson",
    type: "article",
    body: null,
    duration_seconds: null,
    is_required: false,
    is_free_preview: false,
    display_order: 1,
    instructions: null,
    video_status: null,
    files: [],
    exercise_files: [],
    ...values
  };
}

const file = { id: "f1", title: "Workbook", file_name: "workbook.pdf", mime_type: "application/pdf", size_bytes: 2048, display_order: 1 };

function course(values: Partial<LmsCourseDetail> = {}): LmsCourseDetail {
  return {
    id: "c1",
    title: "Course",
    slug: "course",
    status: "draft",
    category_id: null,
    level_id: null,
    description: null,
    who_its_for: null,
    price: 0,
    is_free: false,
    access_type: "lifetime",
    access_months: null,
    thumbnail_path: null,
    thumbnail_url: null,
    version_id: "v1",
    version_no: 1,
    version_status: "draft",
    draft_status: "draft",
    live_version_no: null,
    is_published_before: false,
    review: null,
    editable: true,
    updated_at: "2026-12-03T00:00:00Z",
    outcomes: [],
    sections: [],
    course_files: [],
    ...values
  };
}

const ready = course({
  category_id: "cat",
  level_id: "lvl",
  description: "A long enough description of the course.",
  who_its_for: "Students applying abroad",
  thumbnail_path: "c1/v1/thumb.png",
  price: 999,
  outcomes: [
    { id: "o1", outcome_text: "One", display_order: 1 },
    { id: "o2", outcome_text: "Two", display_order: 2 }
  ],
  sections: [
    {
      id: "s1",
      title: "Start",
      description: null,
      display_order: 1,
      lessons: [
        lesson({ title: "Read me", body: "Hello", is_required: true, is_free_preview: true }),
        lesson({ title: "Try it", type: "exercise", instructions: "Do this", exercise_files: [file] })
      ]
    }
  ]
});

describe("course checklist", () => {
  it("passes every item for a complete course", () => {
    const items = courseChecklist(ready, template);
    expect(items.filter((item) => !item.ok).map((item) => item.key)).toEqual([]);
    expect(checklistDone(items)).toBe(items.length);
  });

  it("flags an empty draft", () => {
    const items = courseChecklist(course(), template);
    const failing = items.filter((item) => !item.ok).map((item) => item.key);
    expect(failing).toEqual(
      expect.arrayContaining(["category", "level", "description", "outcomes", "who", "thumbnail", "sections", "lessons", "preview", "exercise", "downloads", "price"])
    );
    expect(items.find((item) => item.key === "content")?.ok).toBe(true);
  });

  it("needs an exercise in every section, on any lesson type (as OAS)", () => {
    const twoSections = course({
      ...ready,
      sections: [
        ...ready.sections,
        { id: "s2", title: "Visa", description: null, display_order: 2, lessons: [lesson({ title: "Watch", type: "video", video_status: "ready" })] }
      ]
    });
    const missing = courseChecklist(twoSections, template).find((item) => item.key === "exercise");
    expect(missing?.ok).toBe(false);
    expect(missing?.hint).toContain('"Visa"');

    const withVideoExercise = course({
      ...twoSections,
      sections: [twoSections.sections[0], { ...twoSections.sections[1], lessons: [lesson({ title: "Watch", type: "video", video_status: "ready", instructions: "Note three things." })] }]
    });
    expect(courseChecklist(withVideoExercise, template).find((item) => item.key === "exercise")?.ok).toBe(true);
  });

  it("names lessons that are still empty", () => {
    const withEmpty = course({
      ...ready,
      sections: [{ ...ready.sections[0], lessons: [...ready.sections[0].lessons, lesson({ title: "Blank", type: "download" })] }]
    });
    const content = courseChecklist(withEmpty, template).find((item) => item.key === "content");
    expect(content?.ok).toBe(false);
    expect(content?.hint).toContain('"Blank" needs a file in Files to download');
  });

  it("needs a ready VdoCipher video on every video lesson", () => {
    const withVideo = (video_status: LmsLesson["video_status"]) =>
      course({
        ...ready,
        sections: [{ ...ready.sections[0], lessons: [...ready.sections[0].lessons, lesson({ type: "video", title: "Tour", video_status })] }]
      });
    expect(courseChecklist(withVideo(null), template).find((item) => item.key === "video")?.hint).toContain('"Tour"');
    expect(courseChecklist(withVideo("processing"), template).find((item) => item.key === "video")?.ok).toBe(false);
    expect(courseChecklist(withVideo("ready"), template).find((item) => item.key === "video")?.ok).toBe(true);
    expect(courseChecklist(ready, template).find((item) => item.key === "video")).toBeUndefined();
  });

  it("checks free courses against the template and paid ones against the minimum price", () => {
    expect(courseChecklist(course({ ...ready, is_free: true }), template).find((item) => item.key === "price")?.ok).toBe(false);
    expect(
      courseChecklist(course({ ...ready, is_free: true }), { ...template, free_courses_allowed: true }).find((item) => item.key === "price")?.ok
    ).toBe(true);
    expect(courseChecklist(course({ ...ready, price: 100 }), template).find((item) => item.key === "price")?.ok).toBe(false);
  });

  it("rejects more outcomes than the template allows", () => {
    const outcomes = Array.from({ length: 5 }, (_, index) => ({ id: `o${index}`, outcome_text: `P${index}`, display_order: index }));
    expect(courseChecklist(course({ ...ready, outcomes }), template).find((item) => item.key === "outcomes")?.ok).toBe(false);
  });
});

describe("LMS file rules", () => {
  it("works out the type from the extension per purpose", () => {
    expect(lmsMimeForFileName("Plan.PDF", "file")).toBe("application/pdf");
    expect(lmsMimeForFileName("cover.webp", "thumbnail")).toBe("image/webp");
    expect(lmsMimeForFileName("plan.pdf", "thumbnail")).toBeNull();
    expect(lmsMimeForFileName("run.exe", "file")).toBeNull();
    expect(lmsMimeForFileName("noext", "file")).toBeNull();
  });

  it("checks type and size before giving an upload link", () => {
    expect(checkLmsUploadRequest("file", "a.pdf", 100)).toEqual({ ok: true, mime: "application/pdf" });
    expect(checkLmsUploadRequest("file", "a.pdf", 0).ok).toBe(false);
    expect(checkLmsUploadRequest("file", "a.pdf", 50 * 1024 * 1024 + 1).ok).toBe(false);
    expect(checkLmsUploadRequest("thumbnail", "a.png", 5 * 1024 * 1024 + 1).ok).toBe(false);
    expect(checkLmsUploadRequest("file", "a.svg", 10).ok).toBe(false);
  });

  it("matches first bytes to the type", () => {
    const bytes = (...values: number[]) => new Uint8Array([...values, 0, 0, 0, 0]);
    expect(lmsSignatureMatches(new TextEncoder().encode("%PDF-1.7 rest"), "application/pdf")).toBe(true);
    expect(lmsSignatureMatches(new TextEncoder().encode("<html>"), "application/pdf")).toBe(false);
    expect(lmsSignatureMatches(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "image/png")).toBe(true);
    expect(lmsSignatureMatches(bytes(0xff, 0xd8, 0xff), "image/jpeg")).toBe(true);
    expect(lmsSignatureMatches(bytes(0xff, 0xd8, 0xff), "image/png")).toBe(false);
    const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("....[Content_Types].xml")]);
    expect(lmsSignatureMatches(docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(true);
    expect(lmsSignatureMatches(bytes(0x50, 0x4b, 0x03, 0x04), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(false);
    expect(lmsSignatureMatches(new Uint8Array([1]), "image/png")).toBe(false);
  });

  it("cleans file names for display and storage", () => {
    expect(safeLmsFileName("a/b\\c\u0000.pdf")).toBe("a_b_c_.pdf");
    expect(safeLmsFileName("   ")).toBe("file");
    expect(storageNamePart("My Résumé (final).PDF")).toBe("my-resume-final.pdf");
    expect(storageNamePart("...")).toBe("file");
  });

  it("formats sizes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
