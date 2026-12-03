/**
 * Live `/unitieup` — purified modular body (Hostinger-free cutover).
 * Same shell as `/preview/unitieup` with `live`.
 * Hostinger `uniTieUpHtml` is not served. Locked chrome CSS stays.
 */
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { UniTieupPreviewShell } from "@/features/uni-tieup/uni-tieup-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { cmsMetadata } from "@/lib/cms-metadata";
import {
  resolveStudentExperience
} from "@/lib/student-experience";

export async function generateMetadata() {
  return cmsMetadata("unitieup");
}

export const dynamic = "force-dynamic";

export default async function UniversityTieUpPage() {
  const [state] = await Promise.all([
    resolveStudentExperience()
  ]);
  const studentState = state?.kind ?? "anonymous";

  return (
    <LegacyPage page="unitieup" studentState={studentState}>
      <LivePublicChromeTop state={state && state.kind !== "anonymous" ? state : null} />
      <UniTieupPreviewShell live />
      <PublicFooter />
    </LegacyPage>
  );
}
