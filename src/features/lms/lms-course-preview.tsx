import type { LmsCourseDetail, LmsPreviewFacts, LmsResource } from "@/features/lms/lms-course-types";
import { LESSON_TYPE_LABELS } from "@/features/lms/lms-course-types";
import { formatBytes } from "@/features/lms/lms-files";
import { LmsVideoPlayer } from "@/features/lms/lms-video";

function duration(seconds: number | null) {
  if (!seconds) return null;
  if (seconds < 60) return `${seconds} sec`;
  return `${Math.round(seconds / 60)} min`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Files({ files }: { files: LmsResource[] }) {
  if (!files.length) return null;
  return (
    <ul className="ops-lms-files">
      {files.map((file) => (
        <li key={file.id}>
          <span className="ops-lms-file-name">
            <strong>{file.title}</strong>
            <small>
              {file.file_name} · {formatBytes(file.size_bytes)}
            </small>
          </span>
          <a className="ops-lms-icon-btn" href={`/api/lms/files/${file.id}`}>
            Download
          </a>
        </li>
      ))}
    </ul>
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*$/, "").split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 1)).toUpperCase();
}

/**
 * A course version as students will see it, laid out as OAS's CoursePreviewPage: dark header with
 * the price box beside it, What you'll learn / This course includes / Downloads / Who it's for,
 * Course content and Your teacher. Parts with nothing in them yet are left out, as for students.
 * `inspect` (review queue, course management) lets staff open each lesson to check its content.
 */
export function LmsCoursePreview({
  course,
  category,
  level,
  facts,
  inspect = false
}: {
  course: LmsCourseDetail;
  category?: string;
  level?: string;
  facts?: LmsPreviewFacts | null;
  inspect?: boolean;
}) {
  const lessons = course.sections.flatMap((section) => section.lessons);
  const videoSeconds = lessons.filter((lesson) => lesson.type === "video").reduce((sum, lesson) => sum + (lesson.duration_seconds ?? 0), 0);
  const videoMinutes = Math.round(videoSeconds / 60);
  const fileCount = course.course_files.length + lessons.reduce((sum, lesson) => sum + lesson.files.length + lesson.exercise_files.length, 0);
  const access = facts?.access ?? course.access_type;
  const months = facts ? facts.access_months : course.access_months;
  const teacher = facts?.teacher_name ?? "the teacher";

  return (
    <div className="ops-lms ops-lms-preview">
      <div className="ops-lms-preview-top">
        <div role="region" className="ops-lms-preview-hero" aria-label="Course header">
          <p className="ops-lms-preview-crumbs">
            <span>DIY Courses</span>
            {category ? (
              <>
                <span aria-hidden="true">›</span>
                <span>{category}</span>
              </>
            ) : null}
          </p>
          <h2 className="ops-lms-preview-title">{course.title}</h2>
          {course.description ? <p className="ops-lms-preview-text">{course.description}</p> : null}
          <p className="ops-lms-preview-line">
            <span>
              Created by <strong>{teacher}</strong>
            </span>
            {level ? <span>· {level}</span> : null}
            <span>
              · {plural(lessons.length, "lesson")} · {videoMinutes} min of video
            </span>
          </p>
        </div>

        <aside className="ops-lms-preview-buy" aria-label="Price">
          <div className="ops-lms-preview-thumb">
            {course.thumbnail_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage
              <img src={course.thumbnail_url} alt={`Thumbnail for ${course.title}`} />
            ) : (
              <span>Preview this course</span>
            )}
          </div>
          <p className="ops-lms-preview-price">{course.is_free ? "Free" : `₹${course.price.toLocaleString("en-IN")}`}</p>
          <button type="button" className="ops-lms-btn" disabled>
            {course.is_free ? "Enrol for free" : "Buy this course"}
          </button>
          <small className="ops-lms-muted">Students can enrol once the course is published.</small>
        </aside>
      </div>

      <div className="ops-lms-preview-grid">
        {course.outcomes.length ? (
          <div role="region" className="ops-lms-card" aria-labelledby="lms-pv-learn">
            <h2 id="lms-pv-learn">What you&apos;ll learn</h2>
            <ul className="ops-lms-ticks">
              {course.outcomes.map((outcome) => (
                <li key={outcome.id}>{outcome.outcome_text}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div role="region" className="ops-lms-card" aria-labelledby="lms-pv-includes">
          <h2 id="lms-pv-includes">This course includes</h2>
          <ul className="ops-lms-includes">
            <li>{videoMinutes} min of video</li>
            <li>
              {fileCount} downloadable {fileCount === 1 ? "resource" : "resources"}
            </li>
            {access === "lifetime" ? <li>Lifetime access</li> : <li>{plural(months ?? 12, "month")} of access</li>}
            {facts?.certificate ? <li>Certificate when you finish</li> : null}
          </ul>
        </div>
        {course.course_files.length ? (
          <div role="region" className="ops-lms-card" aria-labelledby="lms-pv-downloads">
            <h2 id="lms-pv-downloads">Downloads</h2>
            {inspect ? (
              <Files files={course.course_files} />
            ) : (
              <ul className="ops-lms-ticks">
                {course.course_files.map((file) => (
                  <li key={file.id}>{file.title}</li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
        {course.who_its_for ? (
          <div role="region" className="ops-lms-card" aria-labelledby="lms-pv-who">
            <h2 id="lms-pv-who">Who this course is for</h2>
            <p className="ops-lms-prose">{course.who_its_for}</p>
          </div>
        ) : null}
      </div>

      <div role="region" className="ops-lms-card" aria-labelledby="lms-pv-content">
        <div className="ops-lms-card-head">
          <h2 id="lms-pv-content">Course content</h2>
          <span className="ops-lms-muted">
            {plural(course.sections.length, "section")} · {plural(lessons.length, "lesson")}
          </span>
        </div>
        {course.sections.length === 0 ? <p className="ops-lms-muted">No sections yet.</p> : null}
        <ol className="ops-lms-preview-sections">
          {course.sections.map((section) => (
            <li key={section.id}>
              <strong>{section.title}</strong>
              {inspect && section.description ? <p className="ops-lms-muted">{section.description}</p> : null}
              {section.lessons.length ? (
                <ul className="ops-lms-preview-lessons">
                  {section.lessons.map((lesson) =>
                    inspect ? (
                      <li key={lesson.id}>
                        <details className="ops-lms-preview-lesson">
                          <summary>
                            <span className={`ops-lms-chip ops-lms-chip--type ops-lms-chip--${lesson.type}`}>{LESSON_TYPE_LABELS[lesson.type]}</span>
                            <span className="ops-lms-lesson-title">{lesson.title}</span>
                            {lesson.is_free_preview ? <span className="ops-lms-chip ops-lms-chip--ok">Free preview</span> : null}
                            {duration(lesson.duration_seconds) ? <span className="ops-lms-muted">{duration(lesson.duration_seconds)}</span> : null}
                          </summary>
                          <LessonBody lesson={lesson} />
                        </details>
                      </li>
                    ) : (
                      <li key={lesson.id} className="ops-lms-preview-row">
                        <span className="ops-lms-lesson-title">{lesson.title}</span>
                        {lesson.is_free_preview ? <span className="ops-lms-chip ops-lms-chip--ok">Free preview</span> : null}
                        {duration(lesson.duration_seconds) ? <span className="ops-lms-muted">{duration(lesson.duration_seconds)}</span> : null}
                      </li>
                    )
                  )}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      </div>

      <div role="region" className="ops-lms-card" aria-labelledby="lms-pv-teacher">
        <h2 id="lms-pv-teacher">Your teacher</h2>
        <div className="ops-lms-preview-teacher">
          <span className="ops-lms-preview-face" aria-hidden="true">
            {initials(teacher)}
          </span>
          <strong>{teacher}</strong>
        </div>
      </div>
    </div>
  );
}

function LessonBody({ lesson }: { lesson: LmsCourseDetail["sections"][number]["lessons"][number] }) {
  return (
    <div className="ops-lms-preview-body">
      {lesson.type === "video" ? (
        lesson.video_status === "ready" ? (
          <LmsVideoPlayer lessonId={lesson.id} />
        ) : (
          <div className="ops-lms-note" role="note">
            {lesson.video_status ? "The video is still being prepared by VdoCipher." : "No video uploaded yet."}
          </div>
        )
      ) : null}
      {lesson.body ? <p className="ops-lms-prose">{lesson.body}</p> : lesson.type === "article" ? <p className="ops-lms-muted">No text yet.</p> : null}
      <Files files={lesson.files} />
      {lesson.type === "download" && lesson.files.length === 0 ? <p className="ops-lms-muted">No files yet.</p> : null}
      {lesson.type === "exercise" || lesson.instructions?.trim() ? (
        <div className="ops-lms-subcard">
          <h4>Exercise</h4>
          {lesson.instructions?.trim() ? <p className="ops-lms-prose">{lesson.instructions}</p> : <p className="ops-lms-muted">No instructions yet.</p>}
          <Files files={lesson.exercise_files} />
        </div>
      ) : null}
    </div>
  );
}
