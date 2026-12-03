/**
 * Live `/purplepremiumhome` — purified modular body (Hostinger-free cutover).
 * Same shell as `/preview/purplepremiumhome` with `live`.
 * Hostinger `purplePremiumHomeHtml` is not served (kept as archive under legacy/generated).
 */
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { getPremiumHomeUnivLogos } from "@/features/premium-home/get-premium-home-univ-logos";
import { PremiumHomePreviewShell } from "@/features/premium-home/premium-home-preview-shell";
import { getUsmleRotationPicksCourses } from "@/features/usmlerotation/get-usmle-rotation-picks-courses";
import "@/features/shell/legacy-header-breakpoints.css";
import { cmsMetadata } from "@/lib/cms-metadata";
import {
  resolveStudentExperience
} from "@/lib/student-experience";

export async function generateMetadata() {
  return cmsMetadata("purplepremiumhome");
}

export const dynamic = "force-dynamic";

export default async function PurplePremiumHomePage() {
  const [state, univLogos, picksCourses] = await Promise.all([
    resolveStudentExperience(),
    getPremiumHomeUnivLogos(),
    getUsmleRotationPicksCourses()
  ]);
  const studentState = state?.kind ?? "anonymous";

  return (
    <LegacyPage page="purplepremiumhome" studentState={studentState}>
      <LivePublicChromeTop state={state && state.kind !== "anonymous" ? state : null} />
      <PremiumHomePreviewShell
        live
        univLogos={univLogos}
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
