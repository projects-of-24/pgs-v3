import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { searchParam } from "@/features/lms/lms-admin-data";
import { lmsDateTime } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { LMS_AUDIT_AREAS, listLmsAudit } from "@/features/lms/lms-support-data";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsAuditPage({ searchParams }: { searchParams: Promise<{ q?: string; area?: string; before?: string }> }) {
  await requireLmsMenuPage("lms-admin-audit");
  const params = await searchParams;
  const q = searchParam(params.q);
  const area = LMS_AUDIT_AREAS.find((item) => item.key === params.area);
  const beforeRaw = searchParam(params.before);
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw).toISOString() : null;
  const rows = await listLmsAudit(q, area?.areas ?? "", before);
  const older = rows.length === 50 ? rows[rows.length - 1].created_at : null;
  const query = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (area) search.set("area", area.key);
    for (const [key, value] of Object.entries(extra)) search.set(key, value);
    return `/ops/lms/admin/audit?${search.toString()}`;
  };
  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow="LMS (Admin) · Admin" title="LMS audit log" description="Every LMS change: who did it, what and when. Newest first." />
      <div className="ops-lms">
        <form className="ops-lms-card ops-lms-add" role="search" aria-label="Filter the audit log" method="get">
          <label className="ops-lms-field" style={{ flex: "2 1 260px" }}>
            <span>Search</span>
            <input className="ops-lms-input" name="q" defaultValue={q} placeholder="What changed, or who (name or email)" maxLength={100} />
          </label>
          <label className="ops-lms-field" style={{ flex: "1 1 200px" }}>
            <span>Area</span>
            <select className="ops-lms-select" name="area" defaultValue={area?.key ?? ""}>
              <option value="">Everything</option>
              {LMS_AUDIT_AREAS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <div style={{ alignSelf: "end" }}>
            <button type="submit" className="ops-lms-btn">
              Filter
            </button>
          </div>
        </form>
        <div role="region" aria-label="Audit entries" className="ops-lms-card">
          {before ? (
            <p className="ops-lms-muted" style={{ marginTop: 0 }}>
              Showing entries before {lmsDateTime(before)}. <Link href={query({})}>Back to the newest</Link>
            </p>
          ) : null}
          {rows.length === 0 ? (
            <p className="ops-lms-empty">Nothing matches.</p>
          ) : (
            <div className="ops-lms-table-wrap">
              <table className="ops-lms-table">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Who</th>
                    <th scope="col">What</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{lmsDateTime(row.created_at)}</td>
                      <td>
                        <strong>{row.actor_name}</strong>
                        {row.actor_email ? (
                          <>
                            <br />
                            <small className="ops-lms-hint">{row.actor_email}</small>
                          </>
                        ) : null}
                      </td>
                      <td>
                        {row.summary || <span className="ops-lms-muted">No details</span>}
                        <br />
                        <span className="ops-lms-audit-action">{row.action}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {older ? (
            <div className="ops-lms-pager">
              <Link href={query({ before: older })} className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
                Older entries
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
