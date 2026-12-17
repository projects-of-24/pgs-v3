import { loginCodeRoute, setNewPassword } from "@/lib/login-code-server";

/** Forgot password, step 3: { password } after the right code → password changed, signed in. */
export async function POST(request: Request) {
  return loginCodeRoute(request, (body) => setNewPassword(body));
}
