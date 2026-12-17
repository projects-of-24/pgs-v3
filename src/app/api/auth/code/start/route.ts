import { LoginError, loginCodeRoute, startChange, startReset, startSignIn, startSignUp } from "@/lib/login-code-server";

/**
 * Step 1 at every door: { mode: "signin" | "signup" | "forgot" | "change", surface, email, password?, redirect? } → the code is
 * emailed. "forgot" is the card's Forgot Password? screen ("reset" is accepted too). Any other mode is refused rather
 * than treated as a sign-in.
 */
export async function POST(request: Request) {
  return loginCodeRoute(request, (body) => {
    if (body.mode === "signin") return startSignIn(request, body);
    if (body.mode === "signup") return startSignUp(request, body);
    if (body.mode === "forgot" || body.mode === "reset") return startReset(request, body);
    // Change password from My profile (signed in): old + new password, or how: "email".
    if (body.mode === "change") return startChange(request, body);
    throw new LoginError("Invalid request.", 400);
  });
}
