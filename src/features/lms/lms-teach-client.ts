import type { LmsCourseDetail } from "@/features/lms/lms-course-types";
import { checkLmsUploadRequest, type LmsUploadPurpose } from "@/features/lms/lms-files";

export type ApiAnswer = {
  ok: boolean;
  status: number;
  message: string;
  errors?: Record<string, string>;
  course?: LmsCourseDetail;
  data: Record<string, unknown>;
};

/** JSON call to the creator API; never throws. */
export async function teachApi(url: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown): Promise<ApiAnswer> {
  try {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const ok = response.ok && data.ok !== false;
    return {
      ok,
      status: response.status,
      message: typeof data.message === "string" ? data.message : ok ? "" : "Something went wrong. Try again.",
      errors: data.errors as Record<string, string> | undefined,
      course: data.course as LmsCourseDetail | undefined,
      data
    };
  } catch {
    return { ok: false, status: 0, message: "Network problem. Check your connection and try again.", data: {} };
  }
}

export function putWithProgress(url: string, form: FormData, onProgress: (percent: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = () => resolve(false);
    request.send(form);
  });
}

/**
 * Upload in three steps: ask the API for a signed link, send the file straight to Supabase
 * Storage, then ask the API to check and record it (confirm).
 */
export async function uploadLmsFile(options: {
  courseId: string;
  purpose: LmsUploadPurpose;
  file: File;
  confirm: (path: string) => Promise<ApiAnswer>;
  onProgress?: (percent: number) => void;
}): Promise<ApiAnswer> {
  const { courseId, purpose, file } = options;
  const check = checkLmsUploadRequest(purpose, file.name, file.size);
  if (!check.ok) return { ok: false, status: 422, message: check.error, data: {} };

  const start = await teachApi(`/api/lms/teach/courses/${courseId}/uploads`, "POST", {
    purpose,
    file_name: file.name,
    size: file.size
  });
  if (!start.ok) return start;
  const uploadUrl = String(start.data.upload_url ?? "");
  const path = String(start.data.path ?? "");
  const contentType = String(start.data.content_type ?? check.mime);

  const form = new FormData();
  form.append("cacheControl", "3600");
  form.append("", new Blob([file], { type: contentType }), file.name);
  const sent = await putWithProgress(uploadUrl, form, options.onProgress ?? (() => undefined));
  if (!sent) return { ok: false, status: 0, message: "The upload stopped. Check your connection and try again.", data: {} };

  return options.confirm(path);
}
