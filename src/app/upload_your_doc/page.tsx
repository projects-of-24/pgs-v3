/**
 * Live Upload Your Docs — `/upload_your_doc`.
 * Doorman: `resolveStudentExperience()` (sign-in + premium entitlement).
 *
 * Hostinger-free cutover:
 * - anonymous + authenticated_standard → Family A (UploadYourDocsPreviewShell)
 * - authenticated_premium → Family B (UploadYourDocsPremiumShell + W1–W3)
 * No shared page + toggle · no ?premium= · do not mix CMS shapes later.
 */
import type { Metadata } from "next";
import { LegacyPage } from "@/components/legacy-page";
import { LivePublicChromeTop } from "@/features/shell/live-public-chrome-top";
import { PublicFooter } from "@/features/shell/public-footer";
import { NoStudentContextPage } from "@/components/no-student-context-page";
import { mapRequiredRequirementsToRowsWithViewHrefs } from "@/features/upload-your-docs/attach-view-hrefs";
import { UploadYourDocsPremiumShell } from "@/features/upload-your-docs/upload-your-docs-premium-shell";
import { UploadYourDocsPreviewShell } from "@/features/upload-your-docs/upload-your-docs-preview-shell";
import "@/features/shell/legacy-header-breakpoints.css";
import { loadPremiumWorkspace, requirePremiumActor } from "@/lib/premium-workspace";
import {
  resolveStudentExperience,
  studentSubjectId,
  type AuthenticatedStudentExperience
} from "@/lib/student-experience";

export const metadata: Metadata = { title: "Upload Your Documents" };
export const dynamic = "force-dynamic";

async function AnonymousFamilyA() {
  const studentState = "anonymous" as const;


  return (
    <LegacyPage page="documents" studentState={studentState}>
      <LivePublicChromeTop state={null} />
      <UploadYourDocsPreviewShell />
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
    <LegacyPage page="documents" studentState={studentState}>
      <LivePublicChromeTop state={state} />
      <UploadYourDocsPreviewShell />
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

  let alertItems: string[] = [];
  let liveRows: Awaited<ReturnType<typeof mapRequiredRequirementsToRowsWithViewHrefs>> = [];
  try {
    const workspace = await loadPremiumWorkspace(studentId);
    alertItems = workspace.alerts.map((alert) => alert.alert_text);
    liveRows = await mapRequiredRequirementsToRowsWithViewHrefs(workspace.requirements);
  } catch {
    alertItems = [];
    liveRows = [];
  }


  return (
    <LegacyPage page="documents" studentState={studentState}>
      <LivePublicChromeTop state={state} />
      <UploadYourDocsPremiumShell
        alertItems={alertItems}
        liveRows={liveRows}
        readOnly={Boolean(state.preview)}
        ipadLab
      />
      <PublicFooter />
    </LegacyPage>
  );
}

export default async function DocumentsPage() {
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
