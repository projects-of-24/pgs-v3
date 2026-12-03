/**
 * Preview QC — PurpleEvents Lite detail template lab.
 * Modular body (fixtures). Live routes stay legacy until cutover.
 * Template id: `lite` — staff may assign to events OR courses later (with courses / future templates).
 * HR-events-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>. No DSIH.
 * HR-events-2: owned split CSS · ZOOM-19: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PurpleEventsPreviewShell } from "@/features/purple-events/purple-events-preview-shell";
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

export default async function PurpleEventsLitePreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/purpleevents-lite")}`;

  return (
    <LegacyPage page="preview-purpleevents-lite" studentState={studentState}>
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
      <PurpleEventsPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}
