import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { searchParam } from "@/features/lms/lms-admin-data";
import { lmsDate } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { listDeskLmsTickets } from "@/features/lms/lms-support-data";
import { LmsTicketChips } from "@/features/lms/lms-support-thread";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "open", label: "Open" },
  { key: "done", label: "Resolved and closed" },
  { key: "all", label: "All" }
] as const;
type View = (typeof VIEWS)[number]["key"];

export default async function LmsSupportDeskPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  await requireLmsMenuPage("lms-admin-support");
  const params = await searchParams;
  const view: View = VIEWS.some((item) => item.key === params.view) ? (params.view as View) : "open";
  const q = searchParam(params.q);
  const rows = await listDeskLmsTickets(view, q);
  const link = (next: View) => `/ops/lms/admin/support?view=${next}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow="LMS (Admin) · People" title="Support desk" description="Tickets creators raise from Help and support. High priority first, then the most recently updated." />
      <div className="ops-lms">
        <form className="ops-lms-card ops-lms-add" role="search" aria-label="Find tickets" method="get">
          <input type="hidden" name="view" value={view} />
          <label className="ops-lms-field" style={{ flex: "2 1 260px" }}>
            <span>Search</span>
            <input className="ops-lms-input" name="q" defaultValue={q} placeholder="Subject, #number or creator" maxLength={100} />
          </label>
          <div style={{ alignSelf: "end" }}>
            <button type="submit" className="ops-lms-btn">
              Search
            </button>
          </div>
        </form>
        <div role="region" aria-label="Tickets" className="ops-lms-card">
          <nav className="ops-lms-tabs" aria-label="Ticket views">
            {VIEWS.map((item) => (
              <Link key={item.key} href={link(item.key)} className="ops-lms-tab" aria-current={item.key === view ? "page" : undefined}>
                {item.label}
              </Link>
            ))}
          </nav>
          {rows.length === 0 ? (
            <p className="ops-lms-empty">{view === "open" ? "No open tickets. All caught up." : "No tickets here."}</p>
          ) : (
            <div className="ops-lms-table-wrap">
              <table className="ops-lms-table">
                <thead>
                  <tr>
                    <th scope="col">Ticket</th>
                    <th scope="col">Creator</th>
                    <th scope="col">Status</th>
                    <th scope="col">Handled by</th>
                    <th scope="col">Waiting on</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/ops/lms/admin/support/${row.id}`}>
                          <strong>
                            #{row.number} {row.subject}
                          </strong>
                        </Link>
                        {row.course_title ? (
                          <>
                            <br />
                            <small className="ops-lms-hint">{row.course_title}</small>
                          </>
                        ) : null}
                      </td>
                      <td>{row.creator_name}</td>
                      <td>
                        <LmsTicketChips status={row.status} priority={row.priority} />
                      </td>
                      <td>{row.assigned_name ?? <span className="ops-lms-muted">Nobody yet</span>}</td>
                      <td>{row.status === "closed" || row.status === "resolved" ? "—" : row.last_from === "admin" ? "Creator" : "LMS team"}</td>
                      <td>{lmsDate(row.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
