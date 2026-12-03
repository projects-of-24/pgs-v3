import { AdminPageHeader } from "@/components/admin-page-header";
import { LmsCertificatePaper, SIGNATURE_CHIP, SIGNATURE_STATUS_LABELS } from "@/features/lms/lms-certificates";
import { loadMySignatureHistory, loadMySignatureOverview, signatureUrls, type LmsSignatureOverview } from "@/features/lms/lms-certificates-data";
import { LmsSignatureUpload } from "@/features/lms/lms-certificates-widgets";
import { lmsDate } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

function statusOf(data: LmsSignatureOverview): { tone: string; title: string; text: string } {
  const latest = data.latest;
  if (!latest || latest.status === "replaced") return { tone: "muted", title: "No signature yet", text: "Upload one. An LMS admin approves it before it goes on your certificates." };
  if (latest.status === "pending") {
    return {
      tone: "review-waiting",
      title: "Waiting for approval",
      text: data.in_use
        ? "An LMS admin is checking your new signature. Until then, certificates keep your approved one."
        : "An LMS admin is checking your signature. Your learners get certificates once it's approved."
    };
  }
  if (latest.status === "rejected") return { tone: "review-changes_requested", title: "A new signature is needed", text: latest.reason ?? "" };
  return { tone: "ok", title: "Approved", text: "It's on every certificate your learners get." };
}

export default async function LmsCertificatesPage() {
  await requireLmsMenuPage("lms-teach-certificates");
  const [data, history] = await Promise.all([loadMySignatureOverview(), loadMySignatureHistory()]);
  const urls = await signatureUrls([data.latest?.path, data.in_use?.path, ...history.map((row) => row.storage_path)]);
  const status = statusOf(data);
  const shown = data.latest?.status === "rejected" || data.latest?.status === "replaced" ? data.in_use?.path : (data.latest?.path ?? data.in_use?.path);

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator)"
        title="Certificates"
        description="One PGS certificate for all your courses. Your name, the course, the learner's name, date and ID fill in automatically. You only add your signature."
      />
      <div className="ops-lms">
        <div className="ops-lms-cert-grid">
          <div role="region" aria-labelledby="lms-sign-heading" className="ops-lms-card">
            <h2 id="lms-sign-heading">Your signature</h2>
            {!data.enabled ? <p className="ops-lms-note">PGS doesn&apos;t issue certificates at the moment.</p> : null}
            <div className="ops-lms-note" role="status">
              <span className={`ops-lms-chip ops-lms-chip--${status.tone}`}>{status.title}</span>
              {status.text ? <p style={{ margin: "6px 0 0" }}>{status.text}</p> : null}
            </div>
            <LmsSignatureUpload hasAny={Boolean(data.latest)} />
            <div className="ops-lms-subcard">
              <h4>Filled in automatically</h4>
              <ul className="ops-lms-list">
                <li>Awarded by: {data.name}</li>
                <li>Course name, for each course</li>
                <li>Learner&apos;s name, date and certificate ID ({data.prefix}-…)</li>
                <li>Design and wording: set by the LMS team</li>
              </ul>
            </div>
            <p className="ops-lms-hint">
              {data.issued} issued across {data.courses} {data.courses === 1 ? "course" : "courses"}
            </p>
          </div>
          <div>
            <p className="ops-lms-hint" style={{ marginTop: 0 }}>
              Preview
            </p>
            <LmsCertificatePaper template={data.template} creatorName={data.name} signatureUrl={shown ? urls.get(shown) : null} />
          </div>
        </div>

        <div role="region" aria-labelledby="lms-sign-history" className="ops-lms-card">
          <h2 id="lms-sign-history">History</h2>
          {history.length === 0 ? (
            <p className="ops-lms-empty">No signatures uploaded yet.</p>
          ) : (
            <ul className="ops-lms-sigs">
              {history.map((row) => (
                <li key={row.id}>
                  <span className="ops-lms-sig-img">
                    {urls.get(row.storage_path) ? (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
                      <img src={urls.get(row.storage_path)} alt={`Signature uploaded ${lmsDate(row.created_at)}`} />
                    ) : (
                      "—"
                    )}
                  </span>
                  <span className="ops-lms-sig-text">
                    <span>
                      <span className={`ops-lms-chip ops-lms-chip--${SIGNATURE_CHIP[row.status]}`}>{SIGNATURE_STATUS_LABELS[row.status]}</span>
                      {row.in_use ? <span className="ops-lms-chip ops-lms-chip--ok">On your certificates</span> : null}
                    </span>
                    <small>
                      Uploaded {lmsDate(row.created_at)}
                      {row.reviewed_at ? ` · ${row.status === "approved" ? "approved" : "rejected"} ${lmsDate(row.reviewed_at)}` : ""}
                    </small>
                    {row.reason ? <small>LMS team: {row.reason}</small> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
