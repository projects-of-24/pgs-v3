/**
 * Premium feed preview — Family B purified body.
 * UI LOCKED (desktop + mobile) — READY TO PORT (replace Hostinger on GO AHEAD).
 * CMS/Ops student wiring + iPad deferred. Live `/student/dashboard` UNTOUCHED until cutover.
 * Figma: desktop `17041:10191` · mobile `206:6666`.
 * HR-feed-1 (2026-12-03): React chrome. No real session → `labFakeAuth` keeps the signed-in-looking
 * chrome ("Aspirant") for Premium QC, as before. HR-feed-2: owned split · ZOOM-16: zoom-free.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { loadFeedNotesBody } from "@/features/student-feed/load-feed-notes";
import { loadFeedQuickDashboardMetrics } from "@/features/student-feed/load-feed-quick-dashboard";
import { listFeedUpcomingEvents } from "@/features/student-feed/list-feed-upcoming-events";
import { StudentFeedPremiumShell } from "@/features/student-feed/premium/student-feed-premium-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { HELLO_ASPIRANT_DEFAULT_AVATAR } from "@/legacy/pages/hello-aspirant";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function StudentFeedPremiumPreviewPage() {
  const state = await resolveStudentExperience();
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentId = signed ? signed.subject.id : null;
  const [univMeet, quickDashboard, notes, upcomingEvents, avatarUrl] = await Promise.all([
    getPublishedUnivMeet(),
    loadFeedQuickDashboardMetrics(studentId),
    loadFeedNotesBody(studentId),
    listFeedUpcomingEvents(),
    signed ? studentExperienceAvatarUrl(signed) : Promise.resolve(HELLO_ASPIRANT_DEFAULT_AVATAR)
  ]);
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/student-feed-premium")}`;

  return (
    <LegacyPage page="preview-student-feed-premium" studentState="authenticated_premium">
      <PublicHeader
        loginHref={loginHref}
        avatarUrl={avatarUrl}
        unreadCount={signed ? signed.unreadCount : 0}
        signedIn={signed ? true : undefined}
        labFakeAuth={!signed}
        notifications={signed ? signed.notifications : []}
        univMeet={univMeet}
      />
      <PublicStrip
        univMeet={univMeet}
        signedIn
        name={signed ? signed.name : "Aspirant"}
        loginHref={loginHref}
      />
      <StudentFeedPremiumShell
        quickDashboard={quickDashboard}
        notesBody={notes.body}
        upcomingEvents={upcomingEvents}
        ipadLab
      />
      <PublicFooter />
    </LegacyPage>
  );
}
