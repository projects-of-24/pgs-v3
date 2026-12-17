import { loginCodeRoute, resendCode } from "@/lib/login-code-server";

/** "Resend OTP": a new code for this browser's request, 60 seconds after the last one. */
export async function POST(request: Request) {
  return loginCodeRoute(request, () => resendCode());
}
