/**
 * Premium Upload Your Docs preview — Family B body.
 * W1: Resource List read-only from loadPremiumWorkspace when Premium.
 * Live Hostinger swap later.
 * HR-uyd-1 (2026-12-03): React chrome. Anonymous keeps the real Login (no fake signed-in chrome), as before.
 * HR-uyd-2: owned split CSS · ZOOM-18: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { mapRequiredRequirementsToRowsWithViewHrefs } from "@/features/upload-your-docs/attach-view-hrefs";
import { UploadYourDocsPremiumShell } from "@/features/upload-your-docs/upload-your-docs-premium-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { loadPremiumWorkspace } from "@/lib/premium-workspace";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl,
  studentSubjectId
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function UploadYourDocsPremiumPreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/upload-your-docs-premium")}`;

  const studentId = signed ? studentSubjectId(signed) : null;

  let alertItems: string[] | undefined;
  let liveRows: Awaited<ReturnType<typeof mapRequiredRequirementsToRowsWithViewHrefs>> | undefined;
  if (studentId && state?.kind === "authenticated_premium") {
    try {
      const workspace = await loadPremiumWorkspace(studentId);
      alertItems = workspace.alerts.map((alert) => alert.alert_text);
      liveRows = await mapRequiredRequirementsToRowsWithViewHrefs(workspace.requirements);
    } catch {
      alertItems = [];
      liveRows = [];
    }
  }

  return (
    <LegacyPage page="preview-upload-your-docs-premium" studentState="authenticated_premium">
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
      <UploadYourDocsPremiumShell alertItems={alertItems} liveRows={liveRows} ipadLab />
      <PublicFooter />
    </LegacyPage>
  );
}
