import { StaffLoginPage } from "@/features/login/staff-login-page";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PGS Studio — Forgot password",
  description: "Reset your PGS Studio staff password."
};

/** Staff Studio forgot password: email → emailed code → new password → signed in. Not student `/forgot_password`. */
export default function StudioForgotPasswordPage() {
  return <StaffLoginPage surface="studio" role="admin" mode="forgot" signInHref="/studio/login" />;
}
