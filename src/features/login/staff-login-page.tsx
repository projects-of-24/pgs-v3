import type { LoginSurface } from "@/lib/login-code-rules";
import { LoginCard, type LoginMode, type LoginRole } from "./login-card";
import { loginFontClass } from "./login-fonts";
import { LoginPhoneBar, LoginSide } from "./login-side";
import "./login.css";

/**
 * The sign-in pages (OAS look, approved canvas 17 Dec 2026): Studio = Admin sign in (/studio/login),
 * Workspace = Mentor sign in (/workspace/login), Guardian (/login?surface=guardian), and their
 * Forgot Password pages (mode "forgot"). Every one asks for the emailed code after the password.
 */
export function StaffLoginPage({ surface, role, mode = "signin", redirect, notice, forgotHref, signInHref }: {
  surface: LoginSurface;
  role: LoginRole;
  mode?: LoginMode;
  redirect?: string;
  notice?: string;
  forgotHref?: string;
  signInHref?: string;
}) {
  return (
    <main className={`pgs-login-screen ${loginFontClass}`}>
      {/* Same box as the student popup (owner, 17 Dec 2026), on a plain white screen. */}
      <div className="pgs-login pgs-login--box">
        <LoginPhoneBar role={role} />
        <LoginSide role={role} />
        <div className="pgs-login__main">
          <LoginCard surface={surface} role={role} initialMode={mode} redirect={redirect} notice={notice} forgotHref={forgotHref} signInHref={signInHref} />
        </div>
      </div>
    </main>
  );
}
