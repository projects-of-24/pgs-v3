/**
 * Live Track Your Progress — `/feed_track_progress`.
 * Doorman: `resolveStudentExperience()` (sign-in + premium entitlement).
 *
 * Hostinger-free cutover (B-live):
 * - anonymous + authenticated_standard → Family A (same structure)
 * - authenticated_premium → Family B (separate structure)
 * No shared page + toggle · no ?premium= · do not mix CMS shapes later.
 */
import type { Metadata } from "next";
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { NoStudentContextPage } from "@/components/no-student-context-page";
import { StaffPreviewBanner } from "@/components/staff-preview-banner";
import { FeedTrackProgressPremiumShell } from "@/features/feed-track-progress/feed-track-progress-premium-shell";
import { FeedTrackProgressPreviewShell } from "@/features/feed-track-progress/feed-track-progress-preview-shell";
import { loadProgressAlerts } from "@/features/feed-track-progress/load-progress-alerts";
import { loadProgressCounselorNotes } from "@/features/feed-track-progress/load-progress-counselor-notes";
import { loadProgressDraftMeter } from "@/features/feed-track-progress/load-progress-draft-meter";
import { loadProgressReviews } from "@/features/feed-track-progress/load-progress-reviews";
import {
  loadProgressResources,
  loadProgressTips
} from "@/features/feed-track-progress/load-progress-tips-resources";
import "@/features/shell/legacy-header-breakpoints.css";
import { requirePremiumActor } from "@/lib/premium-workspace";
import {
  resolveStudentExperience,
  studentSubjectId,
  type AuthenticatedStudentExperience
} from "@/lib/student-experience";

export const metadata: Metadata = { title: "Track Your Progress" };
export const dynamic = "force-dynamic";

function PreviewBanner({ state }: { state: AuthenticatedStudentExperience }) {
  if (!state.preview) return null;
  return (
    <StaffPreviewBanner
      mode="student"
      actorName={state.preview.actorName}
      targetName={state.preview.targetName}
    />
  );
}

async function AnonymousFamilyA() {
  const studentState = "anonymous" as const;


  return (
    <LegacyPage page="progress" studentState={studentState}>
      <LivePublicChromeTop state={null} />
      <FeedTrackProgressPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}

async function StandardFamilyA({
  state
}: {
  state: AuthenticatedStudentExperience;
}) {
  const studentState = "authenticated_standard" as const;


  return (
    <LegacyPage page="progress" studentState={studentState}>
      <PreviewBanner state={state} />
      <LivePublicChromeTop state={state} />
      <FeedTrackProgressPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}

async function PremiumFamilyB({
  state
}: {
  state: AuthenticatedStudentExperience;
}) {
  await requirePremiumActor();

  const studentState = "authenticated_premium" as const;
  const studentId = studentSubjectId(state);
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
    <LegacyPage page="progress" studentState={studentState}>
      <PreviewBanner state={state} />
      <LivePublicChromeTop state={state} />
      <FeedTrackProgressPremiumShell
        alertItems={alertItems}
        meterRows={meter.rows}
        meterCompleted={meter.completed}
        reviewRows={reviews.rows}
        reviewCompleted={reviews.completed}
        noteRows={notes.rows}
        noteWindowSize={notes.windowSize}
        tipSlides={tips.wired ? tips.slides : undefined}
        resourceItems={resources.wired ? resources.items : undefined}
        ipadLab
      />
      <PublicFooter />
    </LegacyPage>
  );
}

export default async function ProgressPage() {
  const state = await resolveStudentExperience();
  if (!state) return <NoStudentContextPage />;

  if (state.kind === "anonymous") {
    return <AnonymousFamilyA />;
  }

  if (state.kind === "authenticated_standard") {
    return <StandardFamilyA state={state} />;
  }

  return <PremiumFamilyB state={state} />;
}
