/**
 * Live `/purplenonmedical` — modular body (Hostinger-free cutover).
 * LIVE-8 (2026-12-03): body = lab-2 `PremiumNonmedical2Shell` (owner QC #57, zoom-free bake) +
 * React chrome (<LivePublicChromeTop/> · <PublicFooter/>). Old `premium-nonmedical` shell no longer served here.
 * Hostinger `purpleNonMedicalHtml` is not served.
 */
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { PremiumNonmedical2Shell } from "@/features/premium-nonmedical-2/premium-nonmedical-2-shell";
import { getUsmleRotationPicksCourses } from "@/features/usmlerotation/get-usmle-rotation-picks-courses";
import "@/features/shell/legacy-header-breakpoints.css";
import { cmsMetadata } from "@/lib/cms-metadata";
import {
  resolveStudentExperience
} from "@/lib/student-experience";

export async function generateMetadata() {
  return cmsMetadata("purplenonmedical");
}

export const dynamic = "force-dynamic";

export default async function PurpleNonMedicalPage() {
  const [state, picksCourses] = await Promise.all([
    resolveStudentExperience(),
    getUsmleRotationPicksCourses()
  ]);
  const studentState = state?.kind ?? "anonymous";

  return (
    <LegacyPage page="purplenonmedical" studentState={studentState}>
      <LivePublicChromeTop state={state && state.kind !== "anonymous" ? state : null} />
      <PremiumNonmedical2Shell
        live
        picks={picksCourses.map((row) => ({
          id: row.card.id,
          href: row.card.href,
          cta: row.card.cta,
          blurb: row.card.blurbDesktop,
          blurbMobile: row.card.blurbMobile,
          imageSrc: row.card.imageSrc,
          imageAlt: row.card.imageAlt
        }))}
      />
      <PublicFooter />
    </LegacyPage>
  );
}
