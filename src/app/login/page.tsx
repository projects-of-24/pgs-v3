import { redirect } from "next/navigation";
import HomePage from "@/app/page";
import { OpenStudentLogin } from "@/features/login/student-login-popup";
import { StaffLoginPage } from "@/features/login/staff-login-page";
import { getAuthenticatedUser, safeNext, safeStudentNext } from "@/lib/auth";
import { getStaffContext } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cmsMetadata } from "@/lib/cms-metadata";

export async function generateMetadata() {
  return cmsMetadata("login");
}
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  oauth_unavailable: "Google sign-in is not available yet. Please use your email and password.",
  student_oauth_unavailable: "This Google sign-in could not open a student account. Please use your usual sign-in method or contact support.",
  recovery_unavailable: "That password link has expired. Use Forgot Password? to get a code.",
  auth_callback: "That sign-in link did not work. Please log in again."
};

/**
 * Student log in / sign up opens as a popup (owner, 17 Dec 2026): /login shows the home page with the popup
 * open, and closing it leaves the home page. Every Login link elsewhere opens the same popup in place
 * (src/features/login/student-login-popup.tsx). ?signup=1 opens Sign up.
 * Guardians keep their own page (?surface=guardian). Staff sign in at /studio/login and /workspace/login.
 */
export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<{ redirect?: string; error?: string; surface?: string; signup?: string; mode?: string }>;
}) {
  const params = await searchParams;
  const user = await getAuthenticatedUser();
  if (user) {
    const staff = await getStaffContext();
    if (staff) {
      // Staff cannot use the student login: clear the session, show the student popup.
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } else {
      redirect(params.surface === "guardian" ? safeNext(params.redirect, "/portal") : safeStudentNext(params.redirect));
    }
  }
  const notice = params.error ? NOTICES[params.error] : undefined;
  if (params.surface === "guardian") {
    return <StaffLoginPage surface="guardian" role="guardian" redirect={safeNext(params.redirect, "/portal")} notice={notice} />;
  }
  const signup = params.signup === "1" || params.mode === "signup";
  return (
    <>
      <HomePage />
      <OpenStudentLogin mode={signup ? "signup" : "signin"} redirect={params.redirect ?? "/student/dashboard"} closeTo="/" notice={notice} />
    </>
  );
}
