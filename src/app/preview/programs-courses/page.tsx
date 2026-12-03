/**
 * Preview QC — Courses detail template lab (`detail_template = courses`).
 * Modular body (fixtures). Live `/programsfull/program/:id` stays legacy.
 * Desk Figma `17071:15293` · Mob `551:9015`.
 * HR-courses-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>. No DSIH.
 * HR-courses-2: owned split CSS · ZOOM-20: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { ProgramsCoursesPreviewShell } from "@/features/programs-courses/programs-courses-preview-shell";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function ProgramsCoursesPreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/programs-courses")}`;

  return (
    <LegacyPage page="preview-programs-courses" studentState={studentState}>
      <PublicHeader
        loginHref={loginHref}
        avatarUrl={avatarUrl}
        unreadCount={signed ? signed.unreadCount : 0}
        signedIn={Boolean(signed)}
        notifications={signed ? signed.notifications : []}
        univMeet={univMeet}
      />
      <PublicStrip
        univMeet={univMeet}
        signedIn={Boolean(signed)}
        name={signed ? signed.name : "User"}
        loginHref={loginHref}
      />
      <ProgramsCoursesPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}
