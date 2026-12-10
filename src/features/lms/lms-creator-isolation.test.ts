import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, adminRpc, verifyUploadedObject, removeLmsObjects, vdoDelete, vdoStatus } = vi.hoisted(() => ({
  rpc: vi.fn(),
  adminRpc: vi.fn(),
  verifyUploadedObject: vi.fn(),
  removeLmsObjects: vi.fn(),
  vdoDelete: vi.fn(),
  vdoStatus: vi.fn()
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { video_id: "video-1" } }) }) }) })
  }) }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: adminRpc }) }));
vi.mock("@/lib/server-security", () => ({ logServerError: vi.fn() }));
vi.mock("@/features/lms/lms-upload-verify", () => ({ verifyUploadedObject, verifyUploadedVideo: vi.fn() }));
vi.mock("@/features/lms/lms-course-data", () => ({ removeLmsObjects, loadLmsCourseDetail: vi.fn(async () => ({})) }));
vi.mock("@/features/lms/lms-vdocipher", () => ({ vdoConfigured: () => true, vdoDelete, vdoStatus }));
vi.mock("@/features/lms/lms-server", async (original) => ({
  ...(await original<typeof import("@/features/lms/lms-server")>()),
  requireLmsMenu: vi.fn(async () => ({ user: { id: "creator-b" } }))
}));

import { POST as addFile } from "@/app/api/lms/teach/courses/[id]/files/route";
import { PUT as setThumbnail } from "@/app/api/lms/teach/courses/[id]/thumbnail/route";
import { POST as videoStep } from "@/app/api/lms/teach/lessons/[id]/video/[step]/route";
import { flushLmsVideoTrash } from "@/features/lms/lms-teach-api";

const course = "d0320000-0000-4000-8000-0000000000c1";
const context = { params: Promise.resolve({ id: course }) };
const send = (method: string, body: unknown) =>
  new Request("https://pgs.test/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  adminRpc.mockResolvedValue({ data: [], error: null });
});

describe("one creator cannot delete another creator's files", () => {
  beforeEach(() => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "That course no longer exists." } });
  });

  it.each([
    ["file", () => addFile(send("POST", { path: `${course}/v/notes.pdf`, file_name: "notes.pdf" }), context)],
    ["thumbnail", () => setThumbnail(send("PUT", { path: `${course}/v/cover.png` }), context)]
  ])("refuses a %s in another creator's course before touching storage", async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(404);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("lms_teach_upload_target", { p_course: course });
    expect(verifyUploadedObject).not.toHaveBeenCalled();
    expect(removeLmsObjects).not.toHaveBeenCalled();
  });
});

describe("video status", () => {
  const check = { params: Promise.resolve({ id: course, step: "check" }) };

  it("records VdoCipher's answer with the server client, after the ownership check", async () => {
    rpc.mockResolvedValue({ data: course, error: null });
    vdoStatus.mockResolvedValue({ status: "processing", seconds: null });
    const response = await videoStep(send("POST", {}), check);
    expect(response.status).toBe(200);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["lms_teach_video_target"]);
    expect(adminRpc).toHaveBeenCalledWith("lms_video_mark_by_id", { p_video_id: "video-1", p_status: "processing", p_seconds: null });
  });

  it("stops before asking VdoCipher when the lesson is another creator's", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "That course no longer exists." } });
    const response = await videoStep(send("POST", {}), check);
    expect(response.status).toBe(404);
    expect(vdoStatus).not.toHaveBeenCalled();
    expect(adminRpc).not.toHaveBeenCalled();
  });
});

describe("video removal queue", () => {
  it("is read and refilled only with the server client", async () => {
    adminRpc.mockResolvedValueOnce({ data: ["video-1", "video-2"], error: null });
    vdoDelete.mockResolvedValue(["video-2"]);
    await flushLmsVideoTrash();
    expect(vdoDelete).toHaveBeenCalledWith(["video-1", "video-2"]);
    expect(adminRpc).toHaveBeenLastCalledWith("lms_video_trash_put", { p_ids: ["video-2"] });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("deletes nothing when the queue cannot be read", async () => {
    adminRpc.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
    await expect(flushLmsVideoTrash()).resolves.toBeUndefined();
    expect(vdoDelete).not.toHaveBeenCalled();
  });
});
