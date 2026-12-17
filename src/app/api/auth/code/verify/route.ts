import { loginCodeRoute, verifyCode } from "@/lib/login-code-server";

/** Step 2: { code } → signed in (redirect), or for a forgot password, the new-password step. */
export async function POST(request: Request) {
  return loginCodeRoute(request, (body) => verifyCode(body));
}
