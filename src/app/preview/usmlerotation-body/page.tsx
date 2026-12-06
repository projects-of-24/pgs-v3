/**
 * Preview QC — USMLE Rotation modular body lab.
 * HR-usmlerotation-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>
 * (same tree as /preview/purplepremiumhome). No chrome HTML strings (DSIH).
 * HR-usmlerotation-2: CSS = owned split (OWNED_SPLIT_ROUTES) — no Hostinger style.css / responsive.css.
 * ZOOM-13: zoom-free (ZOOM_FREE_ROUTES) + generated bake on the shell.
 * Same body as live with `live` flag. Live `/usmlerotation` unchanged until its own cutover.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { getUsmleRotationExploreCourses } from "@/features/usmlerotation/get-usmle-rotation-courses";
import { getUsmleRotationPicksCourses } from "@/features/usmlerotation/get-usmle-rotation-picks-courses";
import { UsmleRotationPreviewShell } from "@/features/usmlerotation/usmle-rotation-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function UsmleRotationBodyPreviewPage() {
  const [state, univMeet, courses, picksCourses] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet(),
    getUsmleRotationExploreCourses(),
    getUsmleRotationPicksCourses()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/usmlerotation-body")}`;

  return (
    <LegacyPage page="preview-usmlerotation-body" studentState={studentState}>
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
      <UsmleRotationPreviewShell
        courses={courses}
        picksCourses={picksCourses}
        isLoggedIn={Boolean(signed)}
        live
        ipadLab
      />
      <PublicFooter />
    </LegacyPage>
  );
}
