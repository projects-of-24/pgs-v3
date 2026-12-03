/**
 * Preview QC — Family A locked Track Your Progress (anon / standard).
 * Live `/feed_track_progress` uses the same Family A shell for non-Premium.
 * Bands: desktop >1366 · mobile ≤600 · iPad deferred.
 * HR-ftp-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>. No DSIH.
 * HR-ftp-2: owned split CSS · ZOOM-17: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { FeedTrackProgressPreviewShell } from "@/features/feed-track-progress/feed-track-progress-preview-shell";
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

export default async function FeedTrackProgressPreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/feed-track-progress")}`;

  return (
    <LegacyPage page="preview-feed-track-progress" studentState={studentState}>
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
      <FeedTrackProgressPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}
