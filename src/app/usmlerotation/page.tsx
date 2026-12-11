/**
 * Live `/usmlerotation` — purified modular body (cutover from Hostinger HTML).
 * Same shell as `/preview/usmlerotation-body`. Chrome aesthetic pass deferred.
 */
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { getUsmleRotationExploreCourses } from "@/features/usmlerotation/get-usmle-rotation-courses";
import { getUsmleRotationPicksCourses } from "@/features/usmlerotation/get-usmle-rotation-picks-courses";
import { UsmleRotationPreviewShell } from "@/features/usmlerotation/usmle-rotation-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { cmsMetadata } from "@/lib/cms-metadata";
import {
  resolveStudentExperience
} from "@/lib/student-experience";

export async function generateMetadata() {
  return cmsMetadata("usmlerotation");
}

export const dynamic = "force-dynamic";

export default async function UsmleRotationPage() {
  const [state, courses, picksCourses] = await Promise.all([
    resolveStudentExperience(),
    getUsmleRotationExploreCourses(),
    getUsmleRotationPicksCourses()
  ]);
  const studentState = state?.kind ?? "anonymous";
  const isLoggedIn = Boolean(state && state.kind !== "anonymous");


  return (
    <LegacyPage page="usmlerotation" studentState={studentState}>
      <LivePublicChromeTop state={state && state.kind !== "anonymous" ? state : null} />
      <UsmleRotationPreviewShell
        courses={courses}
        picksCourses={picksCourses}
        isLoggedIn={isLoggedIn}
        live
        ipadLab
      />
      <PublicFooter />
    </LegacyPage>
  );
}
