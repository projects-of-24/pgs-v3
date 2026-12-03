"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Upload } from "lucide-react";
import type { LmsCourseDetail, LmsLesson } from "@/features/lms/lms-course-types";
import { checkLmsVideoRequest, LMS_VIDEO_ACCEPT } from "@/features/lms/lms-files";
import { putWithProgress, teachApi } from "@/features/lms/lms-teach-client";
import { lmsConfirm } from "@/features/lms/lms-dialog";

const CHECK_EVERY_MS = 15_000;

/** Local development only: posts the file to VdoCipher's upload link with the fields it gave our server. */
function postToVdoCipher(link: string, fields: Record<string, string>, file: File, onProgress: (percent: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append("file", file);
    const request = new XMLHttpRequest();
    request.open("POST", link);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = () => resolve(false);
    request.send(form);
  });
}

/** The video's length, read in the browser before it uploads (as OAS videoSeconds); 0 if unknown. */
function videoSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const element = document.createElement("video");
    const done = (seconds: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0);
    };
    const timer = setTimeout(() => done(0), 10_000);
    element.preload = "metadata";
    element.onloadedmetadata = () => {
      clearTimeout(timer);
      done(element.duration);
    };
    element.onerror = () => {
      clearTimeout(timer);
      done(0);
    };
    element.src = url;
  });
}

/**
 * "Lesson video" in the creator's editor, as OAS LessonVideo: upload (its length is read first),
 * play it back, replace or remove it. The file goes to our private lms-videos bucket and VdoCipher
 * imports it from there; it is Processing for a few minutes and this panel asks every 15 seconds.
 */
export function LmsVideoPanel({
  lesson,
  editable,
  onCourse,
  onMessage
}: {
  lesson: LmsLesson;
  editable: boolean;
  onCourse: (course: LmsCourseDetail) => void;
  onMessage: (kind: "ok" | "error", text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const status = lesson.video_status;
  const uploading = progress !== null;
  // Older rows can still say "uploading": treat them as waiting on VdoCipher too.
  const waiting = status === "processing" || status === "uploading";

  // One timer per waiting video, as OAS.
  useEffect(() => {
    if (!waiting || uploading) return;
    const ask = async () => {
      const result = await teachApi(`/api/lms/teach/lessons/${lesson.id}/video/check`, "POST", {});
      if (result.course) onCourse(result.course);
    };
    void ask();
    const timer = setInterval(() => void ask(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when the state changes
  }, [waiting, uploading, lesson.id]);

  async function pick(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    const allowed = checkLmsVideoRequest(file.name, file.size);
    if (!allowed.ok) return onMessage("error", allowed.error);
    if (status && !(await lmsConfirm({ title: "Replace the current video?", text: "The new one takes its place once it is uploaded.", confirm: "Replace" }))) return;
    setProgress(0);
    const seconds = await videoSeconds(file);
    const start = await teachApi(`/api/lms/teach/lessons/${lesson.id}/video`, "POST", { file_name: file.name, size: file.size });
    const uploadUrl = typeof start.data.upload_url === "string" ? start.data.upload_url : "";
    const path = typeof start.data.path === "string" ? start.data.path : "";
    if (!start.ok || !uploadUrl || !path) {
      setProgress(null);
      return onMessage("error", start.message || "Couldn't start the upload.");
    }
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", new Blob([file], { type: allowed.mime }), file.name);
    const sent = await putWithProgress(uploadUrl, form, setProgress);
    if (!sent) {
      setProgress(null);
      return onMessage("error", "The upload stopped. Check your connection and upload again.");
    }
    const done = await teachApi(`/api/lms/teach/lessons/${lesson.id}/video/confirm`, "POST", { path, seconds });
    // Local development only: VdoCipher can't fetch from local Supabase, so post the file to it.
    const direct = done.ok ? (done.data.direct_upload as { uploadLink?: string; fields?: Record<string, string> } | undefined) : undefined;
    if (direct?.uploadLink && direct.fields) {
      setProgress(0);
      const posted = await postToVdoCipher(direct.uploadLink, direct.fields, file, setProgress);
      if (!posted) {
        setProgress(null);
        if (done.course) onCourse(done.course);
        return onMessage("error", "The upload to VdoCipher stopped. Check your connection and upload again.");
      }
    }
    setProgress(null);
    if (done.course) onCourse(done.course);
    onMessage(done.ok ? "ok" : "error", done.ok ? "Video uploaded. VdoCipher gets it ready to stream, which takes a few minutes." : done.message);
  }

  async function remove() {
    if (!(await lmsConfirm({ title: "Remove this video?", text: "It comes off the lesson.", confirm: "Remove", danger: true }))) return;
    setBusy(true);
    const result = await teachApi(`/api/lms/teach/lessons/${lesson.id}/video`, "DELETE");
    setBusy(false);
    if (result.course) onCourse(result.course);
    onMessage(result.ok ? "ok" : "error", result.ok ? "Video removed." : result.message);
  }

  return (
    <div className="ops-lms-subcard ops-lms-lesson-video">
      <h4>Lesson video</h4>
      {uploading ? (
        <>
          <p className="ops-lms-video-state" role="status">
            Uploading… {progress}%
          </p>
          <div className="ops-lms-meter" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </div>
        </>
      ) : status === "ready" ? (
        <LmsVideoPlayer lessonId={lesson.id} />
      ) : status === "failed" ? (
        <p className="ops-lms-error">VdoCipher couldn&apos;t process this video. Upload it again, or try another file.</p>
      ) : waiting ? (
        <p className="ops-lms-video-state" role="status">
          <span className="ops-lms-chip ops-lms-chip--video-processing">Processing</span> Processing at VdoCipher. This usually takes a few minutes; it plays
          here once it&apos;s ready.
        </p>
      ) : (
        <p className="ops-lms-video-state ops-lms-muted">No video yet</p>
      )}
      {editable ? (
        <div className="ops-lms-actions" style={{ justifyContent: "flex-start" }}>
          <input ref={input} type="file" className="ops:sr-only" accept={LMS_VIDEO_ACCEPT} tabIndex={-1} onChange={(event) => void pick(event.target.files?.[0])} />
          <button type="button" className="ops-lms-btn ops-lms-btn--ghost" disabled={uploading || busy} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" width={16} height={16} />
            {uploading ? "Uploading…" : status ? "Replace video" : "Upload video"}
          </button>
          {status && !uploading ? (
            <button type="button" className="ops-lms-icon-btn ops-lms-icon-btn--danger" disabled={busy} onClick={() => void remove()}>
              Remove video
            </button>
          ) : null}
        </div>
      ) : null}
      {editable ? <small className="ops-lms-hint">MP4, MOV or WebM, 50 MB at most for now. VdoCipher gets it ready to stream, which takes a few minutes.</small> : null}
    </div>
  );
}

/** VdoCipher player. Fetches a 5-minute OTP only when someone presses play. */
export function LmsVideoPlayer({ lessonId }: { lessonId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    const result = await teachApi(`/api/lms/videos/${lessonId}`, "GET");
    setLoading(false);
    if (!result.ok) return setError(result.message);
    const otp = encodeURIComponent(String(result.data.otp));
    const info = encodeURIComponent(String(result.data.playbackInfo));
    setSrc(`https://player.vdocipher.com/v2/?otp=${otp}&playbackInfo=${info}`);
  }

  if (src) {
    return (
      <div className="ops-lms-player">
        <iframe src={src} title="Lesson video" allow="encrypted-media; fullscreen" allowFullScreen />
      </div>
    );
  }
  return (
    <div className="ops-lms-player ops-lms-player--idle">
      <button type="button" className="ops-lms-btn" disabled={loading} onClick={() => void load()}>
        <Play aria-hidden="true" width={16} height={16} />
        {loading ? "Loading…" : "Play video"}
      </button>
      {error ? (
        <p className="ops-lms-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
