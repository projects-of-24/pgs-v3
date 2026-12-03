/**
 * Preview QC — Family A locked Upload Your Docs (anon / standard).
 * Body = purified modular React (no Hostinger page CSS).
 * Bands: desktop >1366 · mobile ≤600 · iPad deferred.
 * HR-uyd-1 (2026-12-03): React chrome = <PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>. No DSIH.
 * HR-uyd-2: owned split CSS · ZOOM-18: zoom-free + generated bake on the shell.
 */
import { LegacyPage } from "@/components/legacy-page";
import { PublicFooter } from "@/features/shell/public-footer";
import { PublicHeader } from "@/features/shell/public-header";
import { PublicStrip } from "@/features/shell/public-strip-react";
import { getPublishedUnivMeet } from "@/features/shell/univmeet-slots";
import { UploadYourDocsPreviewShell } from "@/features/upload-your-docs/upload-your-docs-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import {
  resolveStudentExperience,
  studentExperienceAvatarUrl
} from "@/lib/student-experience";

export const dynamic = "force-dynamic";

export default async function UploadYourDocsPreviewPage() {
  const [state, univMeet] = await Promise.all([
    resolveStudentExperience(),
    getPublishedUnivMeet()
  ]);
  const signed = state && state.kind !== "anonymous" ? state : null;
  const studentState = state?.kind ?? "anonymous";
  const avatarUrl = signed ? await studentExperienceAvatarUrl(signed) : null;
  const loginHref = `/login?redirect=${encodeURIComponent("/preview/upload-your-docs")}`;

  return (
    <LegacyPage page="preview-upload-your-docs" studentState={studentState}>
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
      <UploadYourDocsPreviewShell />
      <PublicFooter />
    </LegacyPage>
  );
}
