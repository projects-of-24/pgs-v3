/**
 * Preview QC — purplePREMIUM HOME modular body lab.
 * HR-premiumhome-1 (2026-12-02): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>
 * (same tree as /preview/purpleusmle-2). No chrome HTML strings (DSIH).
 * HR-premiumhome-2: CSS = owned split (OWNED_SPLIT_ROUTES) — no Hostinger style.css / responsive.css.
 * Same body as live with `live` flag.
 */
import { LegacyPage } from "@/components/legacy-page";
import { getPremiumHomeUnivLogos } from "@/features/premium-home/get-premium-home-univ-logos";
import { PremiumHomePreviewShell } from "@/features/premium-home/premium-home-preview-shell";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { getUsmleRotationPicksCourses } from "@/features/usmlerotation/get-usmle-rotation-picks-courses";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function PurplePremiumHomePreviewPage() {
  const [state, univMeet, univLogos, picksCourses] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet(),
    getPremiumHomeUnivLogos(),
    getUsmleRotationPicksCourses()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/purplepremiumhome")}`;

  return (
    <LegacyPage page="preview-purplepremiumhome" studentState={studentState}>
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
      <PremiumHomePreviewShell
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
