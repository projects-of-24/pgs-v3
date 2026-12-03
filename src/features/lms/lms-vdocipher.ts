import "server-only";
import { LmsHttpError } from "@/features/lms/lms-server";

/**
 * VdoCipher API (server only), as OAS apps/api/src/teach/vdocipher.js. The secret never reaches
 * the browser. VdoCipher imports each lesson video from a signed link to our copy in the
 * lms-videos bucket; the browser only ever gets a 5-minute OTP to play one video.
 * https://www.vdocipher.com/docs/server/
 */
const API = "https://dev.vdocipher.com/api";

export type VdoState = { status: "processing" | "ready" | "failed"; seconds: number | null };

function secret(): string {
  const value = process.env.VDOCIPHER_API_SECRET?.trim();
  if (!value) throw new LmsHttpError(422, "Video upload isn't set up yet. Add VDOCIPHER_API_SECRET to the server settings.");
  return value;
}

export function vdoConfigured(): boolean {
  return Boolean(process.env.VDOCIPHER_API_SECRET?.trim());
}

async function call(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const { json, ...rest } = init;
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      ...rest,
      cache: "no-store",
      headers: {
        Authorization: `Apisecret ${secret()}`,
        Accept: "application/json",
        ...(json === undefined ? {} : { "Content-Type": "application/json" })
      },
      body: json === undefined ? rest.body : JSON.stringify(json),
      signal: AbortSignal.timeout(20_000)
    });
  } catch (error) {
    if (error instanceof LmsHttpError) throw error;
    throw new LmsHttpError(400, "Couldn't reach VdoCipher. Try again.");
  }
  return response;
}

const VIDEO_ID = /^[0-9a-zA-Z]{16,64}$/;

/** VdoCipher refusing the account (trial limit, plan or key): its own words, as OAS. */
async function refusal(response: Response): Promise<LmsHttpError> {
  const said = await response
    .json()
    .then((body: { message?: unknown }) => String(body?.message ?? "").replace(/\s+/g, " ").trim().slice(0, 200))
    .catch(() => "");
  return new LmsHttpError(422, said ? `VdoCipher refused the video: ${said}` : "VdoCipher refused the video. Check the VdoCipher account and VDOCIPHER_API_SECRET.");
}

/** Asks VdoCipher to fetch the file from this link (good for a few hours); answers its video id. */
export async function vdoImport(link: string, title: string): Promise<string> {
  const response = await call("/videos/importUrl", { method: "PUT", json: { url: link, title: title.slice(0, 120) || "PGS lesson video" } });
  if ([400, 401, 402, 403, 422, 429].includes(response.status)) throw await refusal(response);
  if (!response.ok) throw new LmsHttpError(400, "VdoCipher didn't answer. Try again in a minute.");
  const data = (await response.json().catch(() => ({}))) as { id?: string; videoId?: string };
  const id = data.id ?? data.videoId;
  if (!id || !VIDEO_ID.test(id)) throw new LmsHttpError(400, "VdoCipher sent an unexpected answer. Try again.");
  return id;
}

/**
 * VdoCipher can only import from a public address. Local Supabase (127.0.0.1, a LAN address) isn't
 * one, so on a developer's machine the browser sends our copy straight to VdoCipher instead.
 */
export function isPublicUrl(link: string): boolean {
  let host: string;
  try {
    host = new URL(link).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "::1") return false;
  const ip = host.split(".").map(Number);
  if (ip.length === 4 && ip.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = ip;
    if (a === 10 || a === 127 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254)) return false;
  }
  return true;
}

export type VdoDirectUpload = { videoId: string; uploadLink: string; fields: Record<string, string> };

/** Local development only: a new VdoCipher video and the one-time credentials to post its file. */
export async function vdoCreateUpload(title: string): Promise<VdoDirectUpload> {
  const response = await call(`/videos?title=${encodeURIComponent(title.slice(0, 120) || "PGS lesson video")}`, { method: "PUT" });
  if ([400, 401, 402, 403, 422, 429].includes(response.status)) throw await refusal(response);
  if (!response.ok) throw new LmsHttpError(400, "VdoCipher didn't answer. Try again in a minute.");
  const data = (await response.json().catch(() => ({}))) as { videoId?: string; clientPayload?: Record<string, string> };
  const payload = data.clientPayload ?? {};
  const uploadLink = payload.uploadLink;
  if (!data.videoId || !VIDEO_ID.test(data.videoId) || !uploadLink?.startsWith("https://")) {
    throw new LmsHttpError(400, "VdoCipher sent an unexpected answer. Try again.");
  }
  const fields: Record<string, string> = {};
  for (const key of ["policy", "key", "x-amz-signature", "x-amz-algorithm", "x-amz-date", "x-amz-credential"]) {
    if (typeof payload[key] === "string") fields[key] = payload[key];
  }
  fields.success_action_status = "201";
  fields.success_action_redirect = "";
  return { videoId: data.videoId, uploadLink, fields };
}

/** Where VdoCipher is with a video. */
export async function vdoStatus(videoId: string): Promise<VdoState> {
  const response = await call(`/videos/${encodeURIComponent(videoId)}`);
  if (response.status === 404) return { status: "failed", seconds: null };
  if (!response.ok) throw new LmsHttpError(400, "Couldn't check the video with VdoCipher. Try again.");
  const data = (await response.json()) as { status?: string; length?: number };
  const raw = String(data.status ?? "").toLowerCase();
  const seconds = typeof data.length === "number" && data.length > 0 ? Math.round(data.length) : null;
  if (raw === "ready") return { status: "ready", seconds };
  if (/error|fail|reject/.test(raw)) return { status: "failed", seconds };
  return { status: "processing", seconds };
}

/** A 5-minute OTP to play one video, with a moving watermark of who is watching. */
export async function vdoOtp(videoId: string, watermark: string): Promise<{ otp: string; playbackInfo: string }> {
  const annotate = JSON.stringify([
    { type: "rtext", text: watermark.slice(0, 80), alpha: "0.55", color: "0xFFFFFF", size: "14", interval: "5000" }
  ]);
  const response = await call(`/videos/${encodeURIComponent(videoId)}/otp`, { method: "POST", json: { ttl: 300, annotate } });
  if (!response.ok) throw new LmsHttpError(400, "The video can't play right now. Try again.");
  const data = (await response.json()) as { otp?: string; playbackInfo?: string };
  if (!data.otp || !data.playbackInfo) throw new LmsHttpError(400, "The video can't play right now. Try again.");
  return { otp: data.otp, playbackInfo: data.playbackInfo };
}

/** Deletes videos at VdoCipher. Returns the ids that could not be deleted. */
export async function vdoDelete(videoIds: string[]): Promise<string[]> {
  const ids = videoIds.filter((id) => VIDEO_ID.test(id));
  if (!ids.length) return [];
  try {
    const response = await call(`/videos?videos=${ids.map(encodeURIComponent).join(",")}`, { method: "DELETE" });
    return response.ok ? [] : ids;
  } catch {
    return ids;
  }
}
