import { StaffLoginPage } from "@/features/login/staff-login-page";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PGS Workspace — Forgot password",
  description: "Reset your PGS Workspace staff password."
};

/** Staff Workspace forgot password: email → emailed code → new password → signed in. Not student `/forgot_password`. */
export default function WorkspaceForgotPasswordPage() {
  return <StaffLoginPage surface="workspace" role="mentor" mode="forgot" signInHref="/workspace/login" />;
}
