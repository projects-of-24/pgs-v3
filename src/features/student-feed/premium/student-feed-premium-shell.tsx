/**
 * Family B — Premium student #feed body shell.
 * UI LOCKED (desktop + mobile). Live cutover on `/student/dashboard` Step 3.
 * Passes 1–8 complete. CMS/Ops + iPad + aesthetic pass deferred.
 */
import type { FeedCommentsData } from "../load-feed-comments";
import type { FeedQuickDashboardMetrics } from "../load-feed-quick-dashboard";
import type { FeedUpcomingEvent } from "../feed-upcoming-event";
import type { FeedWhereYouStandData } from "../load-feed-where-you-stand";
import type { StudentFeedTopPick } from "../student-feed-top-picks";
import "../student-feed-preview-shell.css";
/* ZOOM-16 (2026-12-03): generated ×0.9 bake — only active on zoom-free routes (docs/ZOOM-REMOVAL-PLAN.md) */
import "./student-feed-premium-zoom-baked.css";
/* iPad pass (2026-12-06) — rules under [data-pgs-ipad-lab], live + lab (owner QC passed 2026-12-06, iPad-LIVE); docs/STUDENT-FEED-IPAD.md */
import "./student-feed-premium-ipad.css";
import { StudentFeedPremiumComments } from "./student-feed-premium-comments";
import {
  StudentFeedPremiumIdentity,
  type StudentFeedPremiumIdentityProps
} from "./student-feed-premium-identity";
import { StudentFeedPremiumMidCluster } from "./student-feed-premium-mid-cluster";
import { StudentFeedPremiumTopPicks } from "./student-feed-premium-top-picks";
import { StudentFeedPremiumUpcomingEvents } from "./student-feed-premium-upcoming-events";
import { StudentFeedPremiumWhereYouStand } from "./student-feed-premium-where-you-stand";

type Props = {
  quickDashboard?: FeedQuickDashboardMetrics;
  notesBody?: string;
  upcomingEvents?: FeedUpcomingEvent[];
  identity?: StudentFeedPremiumIdentityProps;
  /** WS-FILL-3 mentor-assigned picks; omit → fixture on preview. */
  topPicks?: StudentFeedTopPick[];
  /** WS-FILL-4 Where You Stand; omit → fixture on preview. */
  whereYouStand?: FeedWhereYouStandData;
  /** WS-COMMENTS-2 live comments; omit → fixture on preview. */
  comments?: FeedCommentsData | null;
  commentsReadOnly?: boolean;
  /** iPad pass (2026-12-06) — lab `/preview/student-feed-premium` and the live route pass it → `data-pgs-ipad-lab` (live + lab (owner QC passed 2026-12-06, iPad-LIVE)). */
  ipadLab?: boolean;
};

export function StudentFeedPremiumShell({
  quickDashboard,
  notesBody,
  upcomingEvents,
  identity,
  topPicks,
  whereYouStand,
  comments = null,
  commentsReadOnly = false,
  ipadLab = false
}: Props) {
  return (
    <div
      className="student-feed-preview-shell"
      data-pgs-module="student-feed-premium-preview"
      data-pgs-zoom-baked=""
      data-feed-family="premium"
      data-feed-state="authenticated_premium"
      data-figma-desktop="17041:10191"
      data-figma-mobile="206:6666"
      data-premium-pass="locked-complete"
      data-feed-lock="LOCKED"
      data-cutover="LIVE"
      data-deferred="cms-ops,ipad,aesthetic-pass"
      data-notes-cms="wired"
      data-comments-cms={comments?.fromStore ? "wired-ws-comments-2" : "fixture-preview"}
      data-pgs-ipad-lab={ipadLab ? "" : undefined}
    >
      <div className="student-feed-preview-shell__body">
        <StudentFeedPremiumIdentity {...identity} />
        <div
          className="student-feed-preview-shell__mid-band"
          data-pgs-layout="desktop-cluster-left__picks-right"
        >
          {/* DOM order = Family A: cluster first (left desktop) · picks second (right). */}
          <div className="student-feed-preview-shell__mid-band-cluster">
            <StudentFeedPremiumMidCluster
              quickDashboard={quickDashboard}
              notesBody={notesBody}
            />
          </div>
          <div className="student-feed-preview-shell__mid-band-picks">
            <StudentFeedPremiumTopPicks
              picks={topPicks}
              collapseQuery={ipadLab ? "(max-width: 1366px)" : undefined}
            />
          </div>
        </div>
        <StudentFeedPremiumWhereYouStand data={whereYouStand} />
        <StudentFeedPremiumComments
          live={comments}
          readOnly={commentsReadOnly}
          studentDisplayName={identity ? `${identity.firstName} ${identity.lastName}`.trim() : undefined}
        />
        <StudentFeedPremiumUpcomingEvents events={upcomingEvents} />
      </div>
    </div>
  );
}
