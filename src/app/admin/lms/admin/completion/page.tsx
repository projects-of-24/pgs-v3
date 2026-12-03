import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { SIGNATURE_CHIP, SIGNATURE_STATUS_LABELS } from "@/features/lms/lms-certificates";
import { listLmsSignatures, loadLmsCompletion, loadLmsSignatureCounts, signatureUrls } from "@/features/lms/lms-certificates-data";
import { LmsCertificateTemplateForm, LmsCompletionRulesForm, LmsSignatureDecision } from "@/features/lms/lms-certificates-widgets";
import { lmsDate } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "pending", label: "Waiting" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" }
] as const;
type View = (typeof VIEWS)[number]["key"];

export default async function LmsCompletionPage({ searchParams }: { searchParams: Promise<{ signatures?: string }> }) {
  await requireLmsMenuPage("lms-admin-completion");
  const params = await searchParams;
  const view: View = VIEWS.some((item) => item.key === params.signatures) ? (params.signatures as View) : "pending";
  const [settings, counts, signatures] = await Promise.all([loadLmsCompletion(), loadLmsSignatureCounts(), listLmsSignatures(view)]);
  const urls = await signatureUrls(signatures.map((row) => row.storage_path));
  const { saved: rulesSaved, updated_at: _rulesAt, ...rules } = settings.rules;
  const { saved: templateSaved, updated_at: _templateAt, ...template } = settings.template;
  void _rulesAt;
  void _templateAt;

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Completion and certificates"
        description="How progress and completion work, the one certificate every course uses, and creators' signatures."
      />
      <div className="ops-lms">
        <div role="region" aria-labelledby="lms-rules-heading" className="ops-lms-card">
          <h2 id="lms-rules-heading">Completion rules</h2>
          <LmsCompletionRulesForm initial={rules} saved={rulesSaved} />
        </div>

        <div role="region" aria-labelledby="lms-template-heading" className="ops-lms-card">
          <h2 id="lms-template-heading">Certificate wording</h2>
          <p className="ops-lms-muted" style={{ marginTop: 0 }}>
            One design for every course. The creator&apos;s name, course, learner, date and ID fill in automatically; creators only upload their signature.
          </p>
          <LmsCertificateTemplateForm initial={template} saved={templateSaved} />
        </div>

        <div role="region" aria-labelledby="lms-signatures-heading" className="ops-lms-card">
          <h2 id="lms-signatures-heading">Creator signatures</h2>
          <p className="ops-lms-muted" style={{ marginTop: 0 }}>
            Creators upload their signature in Certificates. Learners get certificates only once it&apos;s approved.
          </p>
          <nav className="ops-lms-tabs" aria-label="Signature views">
            {VIEWS.map((item) => (
              <Link key={item.key} href={`/ops/lms/admin/completion?signatures=${item.key}#lms-signatures-heading`} className="ops-lms-tab" aria-current={item.key === view ? "page" : undefined}>
                {item.label} ({counts[item.key]})
              </Link>
            ))}
          </nav>
          {signatures.length === 0 ? (
            <p className="ops-lms-empty">{view === "pending" ? "Nothing waiting for you." : "None yet."}</p>
          ) : (
            <ul className="ops-lms-sigs">
              {signatures.map((row) => (
                <li key={row.id}>
                  <span className="ops-lms-sig-img">
                    {urls.get(row.storage_path) ? (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
                      <img src={urls.get(row.storage_path)} alt={`${row.creator_name}'s signature`} />
                    ) : (
                      "—"
                    )}
                  </span>
                  <span className="ops-lms-sig-text">
                    <strong>{row.creator_name}</strong>
                    <small>
                      {row.creator_email ?? "No email"} · uploaded {lmsDate(row.created_at)}
                      {row.reviewed_at ? ` · ${row.status} ${lmsDate(row.reviewed_at)}${row.reviewer_name ? ` by ${row.reviewer_name}` : ""}` : ""}
                    </small>
                    {row.reason ? <small>Reason: {row.reason}</small> : null}
                    <span>
                      <span className={`ops-lms-chip ops-lms-chip--${SIGNATURE_CHIP[row.status]}`}>{SIGNATURE_STATUS_LABELS[row.status]}</span>
                      {row.in_use ? <span className="ops-lms-chip ops-lms-chip--ok">On their certificates</span> : null}
                    </span>
                  </span>
                  {row.status === "pending" ? <LmsSignatureDecision id={row.id} name={row.creator_name} /> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
