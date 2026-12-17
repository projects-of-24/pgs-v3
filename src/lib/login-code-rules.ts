/** Sign-in code rules shared by the screens and the server (src/lib/login-code-server.ts). Client-safe. */

/** student: the /login popup · guardian: /login?surface=guardian · studio: /studio/login · workspace: /workspace/login */
export type LoginSurface = "student" | "studio" | "workspace" | "guardian";

export const CODE_LENGTH = 6;
export const CODE_TRIES = 5;
/** Seconds before "Resend OTP" works. */
export const CODE_WAIT_SECONDS = 60;

/** s••••••a@gmail.com: enough to recognise, not enough to copy. */
export function maskEmail(email: string): string {
  const [name = "", domain = ""] = email.split("@");
  if (!domain) return email;
  const shown = name.length <= 2 ? name.slice(0, 1) : `${name.slice(0, 1)}${"•".repeat(Math.min(name.length - 2, 8))}${name.slice(-1)}`;
  return `${shown}${name.length <= 2 ? "•" : ""}@${domain}`;
}

/** What the four code routes answer. */
export type CodeAnswer = {
  message?: string;
  email?: string;
  resendIn?: number;
  redirect?: string;
  newPassword?: boolean;
  /** Change password: done (other devices signed out, this one stays signed in). */
  changed?: boolean;
  field?: "email" | "password" | "old_password" | "cpassword";
  wrong?: boolean;
  expired?: boolean;
  restart?: boolean;
};

/** POST to /api/auth/code/{start,resend,verify,password}. Network trouble reads as a message, never a throw. */
export async function postCode(path: "start" | "resend" | "verify" | "password", body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: CodeAnswer }> {
  try {
    const response = await fetch(`/api/auth/code/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin"
    });
    const data = (await response.json().catch(() => ({}))) as CodeAnswer;
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { message: "No connection. Please check your internet and try again." } };
  }
}
