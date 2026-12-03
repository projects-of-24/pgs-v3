/**
 * Preview QC — Purple Events face card lab (FACE / T6).
 * Modular face (open + closed). Easy import later.
 * HR-events-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>. No DSIH.
 * HR-events-2: owned split CSS · ZOOM-19: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PurpleEventsFaceLab } from "@/features/purple-events/face-card/purple-events-face-lab";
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

export default async function PurpleEventsFacePreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/purpleevents-face")}`;

  return (
    <LegacyPage page="preview-purpleevents-face" studentState={studentState}>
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
      <PurpleEventsFaceLab />
      <PublicFooter />
    </LegacyPage>
  );
}
