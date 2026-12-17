import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ signin: vi.fn(), signup: vi.fn(), reset: vi.fn() }));
vi.mock("@/lib/login-code-server", async () => {
  const { NextResponse } = await import("next/server");
  class LoginError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return {
    LoginError,
    startSignIn: async () => { calls.signin(); return { which: "signin" }; },
    startSignUp: async () => { calls.signup(); return { which: "signup" }; },
    startReset: async () => { calls.reset(); return { which: "reset" }; },
    loginCodeRoute: async (request: Request, run: (body: Record<string, unknown>) => Promise<object>) => {
      try {
        return NextResponse.json(await run(await request.json()));
      } catch (error) {
        return NextResponse.json({ message: (error as Error).message }, { status: (error as LoginError).status ?? 500 });
      }
    }
  };
});

import { POST } from "./route";

const post = (mode: unknown) =>
  POST(new Request("http://localhost/api/auth/code/start", { method: "POST", body: JSON.stringify({ mode, email: "a@example.test" }) }));

describe("POST /api/auth/code/start", () => {
  beforeEach(() => vi.clearAllMocks());

  it("Forgot Password? (mode forgot, and reset) asks for a reset code, never a sign-in", async () => {
    for (const mode of ["forgot", "reset"]) expect(await (await post(mode)).json()).toEqual({ which: "reset" });
    expect(calls.signin).not.toHaveBeenCalled();
  });

  it("sign in and sign up go to their own step", async () => {
    expect(await (await post("signin")).json()).toEqual({ which: "signin" });
    expect(await (await post("signup")).json()).toEqual({ which: "signup" });
  });

  it("an unknown mode is refused, not treated as a sign-in", async () => {
    const response = await post("other");
    expect(response.status).toBe(400);
    expect(calls.signin).not.toHaveBeenCalled();
  });
});
