/**
 * Live student #feed — `/student/dashboard`.
 * Doorman: `resolveStudentExperience()` (sign-in + premium entitlement).
 *
 * Cutover complete (one-by-one):
 * - Step 1: `authenticated_standard` → Family A locked feed
 * - Step 2: `anonymous` → Family A + placebo identity
 * - Step 3: `authenticated_premium` → Family B Premium feed
 * Aesthetic issues = later single pass. CMS/Ops + iPad deferred.
 */
import type { Metadata } from "next";
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { NoStudentContextPage } from "@/components/no-student-context-page";
import { StaffPreviewBanner } from "@/components/staff-preview-banner";
import { loadFeedComments } from "@/features/student-feed/load-feed-comments";
import { loadFeedNotesBody } from "@/features/student-feed/load-feed-notes";
import { loadFeedQuickDashboardMetrics } from "@/features/student-feed/load-feed-quick-dashboard";
import { loadFeedTopPicks } from "@/features/student-feed/load-feed-top-picks";
import { loadFeedWhereYouStand } from "@/features/student-feed/load-feed-where-you-stand";
import { listFeedUpcomingEvents } from "@/features/student-feed/list-feed-upcoming-events";
import { StudentFeedPremiumShell } from "@/features/student-feed/premium/student-feed-premium-shell";
import { StudentFeedPreviewShell } from "@/features/student-feed/student-feed-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { requirePremiumActor } from "@/lib/premium-workspace";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl,
  type AuthenticatedStudentExperience
} from "@/lib/student-experience";

export const metadata: Metadata = { title: "Student Dashboard" };
export const dynamic = "force-dynamic";

function splitDisplayName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Student", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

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

async function AnonymousModularFeed() {
  const studentState = "anonymous" as const;
  const upcomingEvents = await listFeedUpcomingEvents();


  return (
    <LegacyPage page="student-dashboard" studentState={studentState}>
      <LivePublicChromeTop state={null} />
      <StudentFeedPreviewShell upcomingEvents={upcomingEvents} anonymous />
      <PublicFooter />
    </LegacyPage>
  );
}

async function StandardModularFeed({
  state
}: {
  state: AuthenticatedStudentExperience;
}) {
  const studentState = "authenticated_standard" as const;
  const upcomingEvents = await listFeedUpcomingEvents();


  return (
    <LegacyPage page="student-dashboard" studentState={studentState}>
      <PreviewBanner state={state} />
      <LivePublicChromeTop state={state} />
      <StudentFeedPreviewShell upcomingEvents={upcomingEvents} />
      <PublicFooter />
    </LegacyPage>
  );
}

async function PremiumModularFeed({
  state
}: {
  state: AuthenticatedStudentExperience;
}) {
  await requirePremiumActor();

  const studentState = "authenticated_premium" as const;
  const studentId = state.subject.id;
  const helloAvatar = await studentExperienceAvatarUrl(state);
  const { firstName, lastName } = splitDisplayName(state.name);
  const [quickDashboard, notes, upcomingEvents, topPicks, whereYouStand, comments] = await Promise.all([
    loadFeedQuickDashboardMetrics(studentId),
    loadFeedNotesBody(studentId),
    listFeedUpcomingEvents(),
    loadFeedTopPicks(studentId),
    loadFeedWhereYouStand(studentId),
    loadFeedComments(studentId, state.name)
  ]);


  return (
    <LegacyPage page="student-dashboard" studentState={studentState}>
      <PreviewBanner state={state} />
      <LivePublicChromeTop state={state} />
      <StudentFeedPremiumShell
        quickDashboard={quickDashboard}
        notesBody={notes.body}
        upcomingEvents={upcomingEvents}
        topPicks={topPicks}
        whereYouStand={whereYouStand}
        comments={comments}
        commentsReadOnly={Boolean(state.preview)}
        ipadLab
        identity={{
          firstName,
          lastName,
          pathway: state.profile.study_level?.trim() || "stem PATHWAY",
          avatarUrl: helloAvatar
        }}
      />
      <PublicFooter />
    </LegacyPage>
  );
}

export default async function StudentDashboardPage() {
  const state = await resolveStudentExperience();
  if (!state) return <NoStudentContextPage />;

  if (state.kind === "anonymous") {
    return <AnonymousModularFeed />;
  }

  if (state.kind === "authenticated_standard") {
    return <StandardModularFeed state={state} />;
  }

  return <PremiumModularFeed state={state} />;
}
