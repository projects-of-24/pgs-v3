/**
 * Premium Track Your Progress preview — Family B body.
 * B1: Important Alerts ← `student_alerts` (active, ≤3).
 * B2: #draftMeter ← `student_document_requirements`.
 * B3: #reviewQueue ← `review_queue_items` (student_visible).
 * B4: #counselorNotes ← `counselor_notes` (student_visible).
 * B7c: Useful Tips ← `progress_tips` · Resource Drop ← `progress_resources`.
 * Live `/feed_track_progress` Premium uses the same Family B shell.
 * Figma: desktop `17041:12619` · mobile `206:8075`.
 * HR-ftp-1 (2026-12-03): React chrome. Anonymous keeps the real Login (no fake signed-in chrome), as before.
 * HR-ftp-2: owned split CSS · ZOOM-17: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { FeedTrackProgressPremiumShell } from "@/features/feed-track-progress/feed-track-progress-premium-shell";
import { loadProgressAlerts } from "@/features/feed-track-progress/load-progress-alerts";
import { loadProgressCounselorNotes } from "@/features/feed-track-progress/load-progress-counselor-notes";
import { loadProgressDraftMeter } from "@/features/feed-track-progress/load-progress-draft-meter";
import { loadProgressReviews } from "@/features/feed-track-progress/load-progress-reviews";
import {
  loadProgressResources,
  loadProgressTips
} from "@/features/feed-track-progress/load-progress-tips-resources";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl,
  studentSubjectId
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function FeedTrackProgressPremiumPreviewPage() {
  const state = await resolveStudentExperience();
  const signed = state && state.kind !== "anonymous" ? state : null;
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/feed-track-progress-premium")}`;
  const univMeet = await getPublishedUnivMeet();

  const studentId =
    state && state.kind !== "anonymous" ? studentSubjectId(state) : null;
  const [{ items: alertItems }, meter, reviews, notes, tips, resources] =
    await Promise.all([
      loadProgressAlerts(studentId),
      loadProgressDraftMeter(studentId),
      loadProgressReviews(studentId),
      loadProgressCounselorNotes(studentId),
      loadProgressTips(),
      loadProgressResources()
    ]);

  return (
    <LegacyPage page="preview-feed-track-progress-premium" studentState="authenticated_premium">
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
      <FeedTrackProgressPremiumShell
        alertItems={alertItems}
        meterRows={meter.wired ? meter.rows : undefined}
        meterCompleted={meter.wired ? meter.completed : undefined}
        reviewRows={reviews.wired ? reviews.rows : undefined}
        reviewCompleted={reviews.wired ? reviews.completed : undefined}
        noteRows={notes.wired ? notes.rows : undefined}
        noteWindowSize={notes.wired ? notes.windowSize : undefined}
        tipSlides={tips.wired ? tips.slides : undefined}
        resourceItems={resources.wired ? resources.items : undefined}
        ipadLab
      />
      <PublicFooter />
    </LegacyPage>
  );
}
