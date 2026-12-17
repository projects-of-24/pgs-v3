import { describe, expect, it } from "vitest";
import { authCookieOptions } from "./login-session";

describe("Remember me cookie options", () => {
  const options = { path: "/", sameSite: "lax", maxAge: 34_560_000 };

  it("drops the expiry of the session cookies when Remember me is unticked", () => {
    expect(authCookieOptions("sb-127-auth-token", "base64-x", options, true)).toEqual({ path: "/", sameSite: "lax" });
  });

  it("keeps the expiry when Remember me is ticked, for other cookies, and for a sign-out deletion", () => {
    expect(authCookieOptions("sb-127-auth-token", "base64-x", options, false)).toEqual(options);
    expect(authCookieOptions("other", "x", options, true)).toEqual(options);
    const deletion = { path: "/", maxAge: 0 };
    expect(authCookieOptions("sb-127-auth-token", "", deletion, true)).toEqual(deletion);
  });
});
