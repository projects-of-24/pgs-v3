"use client";

import { useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Upload } from "lucide-react";
import type { LmsCourseDetail, LmsResource } from "@/features/lms/lms-course-types";
import { formatBytes, LMS_ACCEPT, type LmsUploadPurpose } from "@/features/lms/lms-files";
import { teachApi, uploadLmsFile, type ApiAnswer } from "@/features/lms/lms-teach-client";
import { lmsConfirm } from "@/features/lms/lms-dialog";

/** A button that uploads one file and reports the fresh course. */
export function LmsUploadButton({
  courseId,
  purpose,
  label,
  disabled,
  confirm,
  onCourse,
  onMessage
}: {
  courseId: string;
  purpose: LmsUploadPurpose;
  label: string;
  disabled?: boolean;
  confirm: (path: string, file: File) => Promise<ApiAnswer>;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: (kind: "ok" | "error", text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [progress, setProgress] = useState<number | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProgress(0);
    const result = await uploadLmsFile({
      courseId,
      purpose,
      file,
      confirm: (path) => confirm(path, file),
      onProgress: setProgress
    });
    setProgress(null);
    if (input.current) input.current.value = "";
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? `Uploaded "${file.name}".` : result.message);
  }

  const busy = progress !== null;
  return (
    <span className="ops-lms-upload">
      <input
        ref={input}
        id={id}
        type="file"
        className="ops:sr-only"
        accept={LMS_ACCEPT[purpose]}
        disabled={disabled || busy}
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <button
        type="button"
        className="ops-lms-btn ops-lms-btn--ghost"
        disabled={disabled || busy}
        onClick={() => input.current?.click()}
      >
        <Upload aria-hidden="true" width={16} height={16} />
        {busy ? `Uploading… ${progress}%` : label}
      </button>
      <small className="ops-lms-hint">
        {purpose === "thumbnail" ? "JPG, PNG or WebP, up to 5 MB." : "PDF, Word, Excel, PowerPoint, ZIP or image, up to 50 MB."}
      </small>
    </span>
  );
}

/** List of files with rename, reorder, delete and download. */
export function LmsFileList({
  files,
  editable,
  onCourse,
  onMessage,
  emptyText
}: {
  files: LmsResource[];
  editable: boolean;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: (kind: "ok" | "error", text: string) => void;
  emptyText: string;
}) {
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  async function run(url: string, method: "POST" | "PATCH" | "DELETE", body: unknown, done: string) {
    setBusy(true);
    const result = await teachApi(url, method, body);
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? done : result.message);
    return result.ok;
  }

  if (!files.length) return <p className="ops-lms-muted">{emptyText}</p>;
  return (
    <ul className="ops-lms-files">
      {files.map((file, index) => (
        <li key={file.id}>
          {renaming?.id === file.id ? (
            <form
              className="ops-lms-inline-edit"
              onSubmit={async (event) => {
                event.preventDefault();
                if (await run(`/api/lms/teach/files/${file.id}`, "PATCH", { title: renaming.title }, "File renamed.")) setRenaming(null);
              }}
            >
              <label className="ops-lms-field" style={{ flex: 1 }}>
                <span className="ops:sr-only">File title</span>
                <input
                  className="ops-lms-input"
                  value={renaming.title}
                  maxLength={160}
                  autoFocus
                  onChange={(event) => setRenaming({ id: file.id, title: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setRenaming(null);
                  }}
                />
              </label>
              <button type="submit" className="ops-lms-btn" disabled={busy}>
                Save
              </button>
              <button type="button" className="ops-lms-btn ops-lms-btn--ghost" onClick={() => setRenaming(null)}>
                Cancel
              </button>
            </form>
          ) : (
            <>
              <span className="ops-lms-file-name">
                <strong>{file.title}</strong>
                <small>
                  {file.file_name} · {formatBytes(file.size_bytes)}
                </small>
              </span>
              <span className="ops-lms-actions">
                <a className="ops-lms-icon-btn" href={`/api/lms/teach/files/${file.id}`} aria-label={`Download ${file.title}`}>
                  <Download aria-hidden="true" />
                </a>
                {editable ? (
                  <>
                    <button
                      type="button"
                      className="ops-lms-icon-btn"
                      aria-label={`Move ${file.title} up`}
                      disabled={busy || index === 0}
                      onClick={() => void run(`/api/lms/teach/files/${file.id}/move`, "POST", { direction: "up" }, "File moved.")}
                    >
                      <ArrowUp aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="ops-lms-icon-btn"
                      aria-label={`Move ${file.title} down`}
                      disabled={busy || index === files.length - 1}
                      onClick={() => void run(`/api/lms/teach/files/${file.id}/move`, "POST", { direction: "down" }, "File moved.")}
                    >
                      <ArrowDown aria-hidden="true" />
                    </button>
                    <button type="button" className="ops-lms-icon-btn" disabled={busy} onClick={() => setRenaming({ id: file.id, title: file.title })}>
                      Rename
                    </button>
                    <button
                      type="button"
                      className="ops-lms-icon-btn ops-lms-icon-btn--danger"
                      disabled={busy}
                      onClick={async () => {
                        if (await lmsConfirm({ title: `Delete ${file.title}?`, confirm: "Delete file", danger: true })) void run(`/api/lms/teach/files/${file.id}`, "DELETE", undefined, "File deleted.");
                      }}
                    >
                      Delete
                    </button>
                  </>
                ) : null}
              </span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Confirm call for a file upload (course file, lesson file or exercise file). */
export function confirmFile(courseId: string, extra: { lesson_id?: string; for_exercise?: boolean }) {
  return (path: string, file: File) =>
    teachApi(`/api/lms/teach/courses/${courseId}/files`, "POST", { path, file_name: file.name, ...extra });
}
