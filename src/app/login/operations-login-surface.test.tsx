import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getAuthenticatedUser: vi.fn(), getStaffContext: vi.fn() }));

vi.mock("next/font/google", () => ({
  Roboto: () => ({ className: "roboto", variable: "roboto-variable" }),
  Bebas_Neue: () => ({ className: "bebas", variable: "bebas-variable" })
}));
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, getAuthenticatedUser: mocks.getAuthenticatedUser };
});
vi.mock("@/lib/staff-auth", () => ({ getStaffContext: mocks.getStaffContext }));
vi.mock("@/app/page", () => ({ default: function HomePage() { return null; } }));
vi.mock("@/lib/cms-metadata", () => ({ cmsMetadata: vi.fn() }));

import LoginPage from "@/app/login/page";
import { OpenStudentLogin } from "@/features/login/student-login-popup";
import { StaffLoginPage } from "@/features/login/staff-login-page";

async function login(params: { redirect?: string; surface?: string; signup?: string }) {
  mocks.getAuthenticatedUser.mockResolvedValue(null);
  mocks.getStaffContext.mockResolvedValue(null);
  return await LoginPage({ searchParams: Promise.resolve(params) });
}
function opener(element: Awaited<ReturnType<typeof login>>) {
  const children = (element.props as { children: Array<{ type: unknown; props: Record<string, unknown> }> }).children;
  return children.find((child) => child.type === OpenStudentLogin);
}

describe("student /login opens the popup over the home page", () => {
  it("ignores legacy staff surface flags: the student popup only (Studio door is /studio/login)", async () => {
    const element = await login({ surface: "operations", redirect: "/admin" });
    expect(opener(element)?.props).toMatchObject({ mode: "signin", redirect: "/admin", closeTo: "/" });
  });

  it("?signup=1 opens Sign up", async () => {
    const element = await login({ signup: "1" });
    expect(opener(element)?.props).toMatchObject({ mode: "signup", redirect: "/student/dashboard" });
  });

  it("keeps guardian surface on the shared URL, as its own page", async () => {
    const element = await login({ surface: "guardian", redirect: "/portal" });
    expect(element.type).toBe(StaffLoginPage);
    expect(element.props).toMatchObject({ surface: "guardian", role: "guardian", redirect: "/portal" });
  });
});
