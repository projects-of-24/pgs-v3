/**
 * Side-test - Family A locked feed (standard).
 * Anonymous = /preview/student-feed-anonymous (placebo identity).
 * Premium = separate /preview/student-feed-premium (Family B).
 * Live /student/dashboard (Hostinger) unchanged.
 * Bands: desktop >1366 · mobile <=600 · iPad deferred.
 * HR-feed-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>. No DSIH.
 * HR-feed-2: owned split CSS · ZOOM-16: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { listFeedUpcomingEvents } from "@/features/student-feed/list-feed-upcoming-events";
import { StudentFeedPreviewShell } from "@/features/student-feed/student-feed-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function StudentFeedPreviewPage() {
  const [state, univMeet, upcomingEvents] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet(),
    listFeedUpcomingEvents()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/student-feed")}`;

  return (
    <LegacyPage page="preview-student-feed" studentState={studentState}>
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
      <StudentFeedPreviewShell upcomingEvents={upcomingEvents} />
      <PublicFooter />
    </LegacyPage>
  );
}
