/**
 * LMS file rules (Phase 2). Shared by the upload API (server) and the editor (browser).
 * Buckets and limits match 20261203100000_lms_phase1_foundation.sql.
 */

export type LmsUploadPurpose = "thumbnail" | "file";

export const LMS_BUCKETS: Record<LmsUploadPurpose, string> = {
  thumbnail: "lms-thumbnails",
  file: "lms-resources"
};

export const LMS_MAX_BYTES: Record<LmsUploadPurpose, number> = {
  thumbnail: 5 * 1024 * 1024,
  file: 50 * 1024 * 1024
};

const IMAGE_TYPES = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"]
} as const;

const FILE_TYPES = {
  "application/pdf": ["pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
  "application/zip": ["zip"],
  ...IMAGE_TYPES
} as const;

export const LMS_ALLOWED_TYPES: Record<LmsUploadPurpose, Record<string, readonly string[]>> = {
  thumbnail: IMAGE_TYPES,
  file: FILE_TYPES
};

/** What the file picker accepts. */
export const LMS_ACCEPT: Record<LmsUploadPurpose, string> = {
  thumbnail: ".jpg,.jpeg,.png,.webp",
  file: ".pdf,.docx,.xlsx,.pptx,.zip,.jpg,.jpeg,.png,.webp"
};

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

/** The file type for this purpose, worked out from the extension (browsers often send no or wrong types). */
export function lmsMimeForFileName(fileName: string, purpose: LmsUploadPurpose): string | null {
  const ext = extensionOf(fileName);
  for (const [mime, exts] of Object.entries(LMS_ALLOWED_TYPES[purpose])) {
    if ((exts as readonly string[]).includes(ext)) return mime;
  }
  return null;
}

/** Display-safe file name: no control characters or slashes, at most 255 characters. */
export function safeLmsFileName(value: string): string {
  const cleaned = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f/\\]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "file").slice(0, 255);
}

/** Storage-safe name part for the object path. */
export function storageNamePart(fileName: string): string {
  const ext = extensionOf(fileName);
  const base = fileName
    .slice(0, ext ? -(ext.length + 1) : undefined)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${base || "file"}${ext ? `.${ext}` : ""}`;
}

export type LmsUploadCheck = { ok: true; mime: string } | { ok: false; error: string };

/** Checks name, type and size before an upload link is given out. */
export function checkLmsUploadRequest(purpose: LmsUploadPurpose, fileName: string, size: number): LmsUploadCheck {
  const mime = lmsMimeForFileName(fileName, purpose);
  if (!mime) {
    return {
      ok: false,
      error: purpose === "thumbnail" ? "Use a JPG, PNG or WebP image." : "Use a PDF, Word, Excel, PowerPoint, ZIP or image file."
    };
  }
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "That file is empty." };
  if (size > LMS_MAX_BYTES[purpose]) {
    return { ok: false, error: purpose === "thumbnail" ? "Images can be up to 5 MB." : "Files can be up to 50 MB." };
  }
  return { ok: true, mime };
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

/**
 * Checks the file's first bytes match its type (after upload, before the file is accepted).
 * `head` is the start of the file (64 KB is enough for the Office checks).
 */
export function lmsSignatureMatches(head: Uint8Array, mime: string): boolean {
  if (head.length < 4) return false;
  switch (mime) {
    case "application/pdf":
      return new TextDecoder().decode(head.slice(0, 5)) === "%PDF-";
    case "image/jpeg":
      return startsWith(head, [0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp":
      return (
        new TextDecoder("latin1").decode(head.slice(0, 4)) === "RIFF" &&
        new TextDecoder("latin1").decode(head.slice(8, 12)) === "WEBP"
      );
    case "application/zip":
      return startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06]);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return startsWith(head, [0x50, 0x4b, 0x03, 0x04]) && new TextDecoder("latin1").decode(head).includes("[Content_Types].xml");
    default:
      return false;
  }
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Video lessons, as OAS: the file goes to the private lms-videos bucket first, then VdoCipher
 * imports it from there. 50 MB at most for now (the bucket's limit, as OAS).
 */
export const LMS_VIDEO_BUCKET = "lms-videos";
export const LMS_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const LMS_VIDEO_ACCEPT = ".mp4,.m4v,.mov,.webm";
const VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

export function lmsVideoMime(fileName: string): string | null {
  return VIDEO_TYPES[extensionOf(fileName)] ?? null;
}

export function checkLmsVideoRequest(fileName: string, size: number): { ok: true; mime: string } | { ok: false; error: string } {
  const mime = lmsVideoMime(fileName);
  if (!mime) return { ok: false, error: "Use an MP4, MOV or WebM video." };
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "That file is empty." };
  if (size > LMS_VIDEO_MAX_BYTES) return { ok: false, error: "Videos can be up to 50 MB for now." };
  return { ok: true, mime };
}

/** The file's first bytes match a video of this type (MP4/MOV: an ISO box; WebM: EBML). */
export function lmsVideoSignatureMatches(head: Uint8Array, mime: string): boolean {
  if (head.length < 12) return false;
  if (mime === "video/webm") return startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]);
  const box = new TextDecoder("latin1").decode(head.slice(4, 8));
  return ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(box);
}
