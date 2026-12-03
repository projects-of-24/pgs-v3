/** Shared by the Completion and certificates page (admin) and the Certificates page (creator). */

export type LmsSignatureStatus = "pending" | "approved" | "rejected" | "replaced";

export type LmsCompletionRules = {
  progress_counts: "required" | "all";
  complete_at: number;
  certificate_enabled: boolean;
  certificate_prefix: string;
  access_length: "lifetime" | "fixed" | "teacher";
  access_months: number;
};

export type LmsCertificateTemplate = {
  title: string;
  subtitle: string;
  name_line: string;
  course_line: string;
  signature_role: string;
};

export const SIGNATURE_STATUS_LABELS: Record<LmsSignatureStatus, string> = {
  pending: "Waiting for approval",
  approved: "Approved",
  rejected: "Rejected",
  replaced: "Replaced before it was checked"
};

export const SIGNATURE_CHIP: Record<LmsSignatureStatus, string> = {
  pending: "review-waiting",
  approved: "ok",
  rejected: "review-changes_requested",
  replaced: "muted"
};

export const LMS_SIGNATURE_MAX_BYTES = 250 * 1024;
export const LMS_SIGNATURE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/** What learners get, in words, from the rules as they are in the form (as OAS). */
export function completionSummary(rules: LmsCompletionRules): string {
  const progress =
    rules.progress_counts === "all" ? "Progress counts every lesson, optional ones too." : "Progress counts required lessons only.";
  const access =
    rules.access_length === "lifetime"
      ? "lifetime"
      : rules.access_length === "fixed"
        ? `${rules.access_months} ${Number(rules.access_months) === 1 ? "month" : "months"} from when they get the course`
        : "set per course by the creator";
  const certificate = rules.certificate_enabled
    ? `a certificate (${rules.certificate_prefix || "…"}-…) is issued right away`
    : "certificates are off";
  return `${progress} The course is complete at ${rules.complete_at}%, and ${certificate}. Access: ${access}.`;
}

/** The certificate with sample details. Signature: an image link, or a placeholder. */
export function LmsCertificatePaper({
  template,
  creatorName,
  signatureUrl,
  label = "Certificate preview"
}: {
  template: LmsCertificateTemplate;
  creatorName?: string;
  signatureUrl?: string | null;
  label?: string;
}) {
  const parts = (template.course_line || "").split("{course}");
  return (
    <figure className="ops-lms-cert" aria-label={label}>
      <div className="ops-lms-cert-frame">
        <p className="ops-lms-cert-title">{template.title || "Certificate"}</p>
        {template.subtitle ? <p className="ops-lms-cert-subtitle">{template.subtitle}</p> : null}
        {template.name_line ? <p className="ops-lms-cert-above">{template.name_line}</p> : null}
        <p className="ops-lms-cert-name">{"{Student name}"}</p>
        <p className="ops-lms-cert-course">
          {parts.map((part, index) => (
            <span key={index}>
              {part}
              {index < parts.length - 1 ? <strong>{"{Course name}"}</strong> : null}
            </span>
          ))}
        </p>
        <div className="ops-lms-cert-sign">
          <span className="ops-lms-cert-col">
            <span>{"{Date}"}</span>
            <small>Date</small>
          </span>
          <span className="ops-lms-cert-seal" aria-hidden="true" />
          <span className="ops-lms-cert-col">
            {signatureUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable
              <img src={signatureUrl} alt="Signature" className="ops-lms-cert-signature" />
            ) : (
              <span className="ops-lms-cert-script">{"{Signature}"}</span>
            )}
            <span>{creatorName ?? "{Creator name}"}</span>
            <small>{template.signature_role}</small>
          </span>
        </div>
        <p className="ops-lms-cert-foot">Certificate ID {"{Certificate ID}"}</p>
      </div>
    </figure>
  );
}
