/**
 * Family A — anonymous feed preview.
 * Same locked body as `/preview/student-feed`; identity = owner placebo.
 * Avatar frame CSS unchanged — image src only.
 * Live `/student/dashboard` UNTOUCHED. Premium = `/preview/student-feed-premium`.
 * HR-feed-1 (2026-12-03): React chrome, always signed-out. HR-feed-2: owned split · ZOOM-16: zoom-free.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { listFeedUpcomingEvents } from "@/features/student-feed/list-feed-upcoming-events";
import { StudentFeedPreviewShell } from "@/features/student-feed/student-feed-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";

export const dynamic = "force-dynamic";

export default async function StudentFeedAnonymousPreviewPage() {
  const [univMeet, upcomingEvents] = await Promise.all([
    getPublishedUnivMeet(),
    listFeedUpcomingEvents()
  ]);
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/student-feed-anonymous")}`;

  return (
    <LegacyPage page="preview-student-feed-anonymous" studentState="anonymous">
      <PublicHeader loginHref={loginHref} signedIn={false} univMeet={univMeet} />
      <PublicStrip univMeet={univMeet} signedIn={false} name="User" loginHref={loginHref} />
      <StudentFeedPreviewShell upcomingEvents={upcomingEvents} anonymous />
      <PublicFooter />
    </LegacyPage>
  );
}
