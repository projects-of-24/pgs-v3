/**
 * Preview QC — Uni Tie-up modular body lab (through UT4 #higlights).
 * Partner CTA removed from Figma (no mob equivalent).
 * Desk Figma `17067:11021` · Mob `524:6634`.
 * HR-unitieup-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>
 * (same tree as /preview/usmlerotation-body). No chrome HTML strings (DSIH).
 * HR-unitieup-2: CSS = owned split (OWNED_SPLIT_ROUTES) — no Hostinger style.css / responsive.css.
 * ZOOM-15: zoom-free (ZOOM_FREE_ROUTES) + generated bake on the shell.
 * Live `/unitieup` unchanged until its own cutover.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { UniTieupPreviewShell } from "@/features/uni-tieup/uni-tieup-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function UniTieupPreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/unitieup")}`;

  return (
    <LegacyPage page="preview-unitieup" studentState={studentState}>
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
      <UniTieupPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}
