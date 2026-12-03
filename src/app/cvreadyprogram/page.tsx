/**
 * Live `/cvreadyprogram` — purified modular body (Hostinger-free cutover).
 * Same shell as `/preview/cvreadyprogram` with `live`.
 * Hostinger `cvReadyProgramHtml` is not served. Locked chrome CSS stays.
 */
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { CvreadyProgramPreviewShell } from "@/features/cvready-program/cvready-program-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { cmsMetadata } from "@/lib/cms-metadata";
import {
  resolveStudentExperience
} from "@/lib/student-experience";

export async function generateMetadata() {
  return cmsMetadata("cvreadyprogram");
}

export const dynamic = "force-dynamic";

export default async function CvReadyProgramPage() {
  const [state] = await Promise.all([
    resolveStudentExperience()
  ]);
  const studentState = state?.kind ?? "anonymous";

  return (
    <LegacyPage page="cvreadyprogram" studentState={studentState}>
      <LivePublicChromeTop state={state && state.kind !== "anonymous" ? state : null} />
      <CvreadyProgramPreviewShell live />
      <PublicFooter />
    </LegacyPage>
  );
}
