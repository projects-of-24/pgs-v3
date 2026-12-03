import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { lmsDate } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { listMyCourseChoices, listMyLmsTickets } from "@/features/lms/lms-support-data";
import { LmsTicketChips } from "@/features/lms/lms-support-thread";
import { LmsNewTicketForm } from "@/features/lms/lms-support-widgets";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsHelpPage() {
  const context = await requireLmsMenuPage("lms-teach-help");
  const [tickets, courses] = await Promise.all([listMyLmsTickets(), listMyCourseChoices(context.user.id)]);
  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow="LMS (Creator)" title="Help and support" description="Ask the LMS team for help and follow your tickets. Replies show here." />
      <div className="ops-lms">
        <div role="region" aria-labelledby="lms-my-tickets" className="ops-lms-card">
          <h2 id="lms-my-tickets">Your tickets</h2>
          {tickets.length === 0 ? (
            <p className="ops-lms-empty">No tickets yet. Raise one below when you need help.</p>
          ) : (
            <div className="ops-lms-table-wrap">
              <table className="ops-lms-table">
                <thead>
                  <tr>
                    <th scope="col">Ticket</th>
                    <th scope="col">Course</th>
                    <th scope="col">Status</th>
                    <th scope="col">Last reply</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id}>
                      <td>
                        <Link href={`/ops/lms/teach/help/${ticket.id}`}>
                          <strong>
                            #{ticket.number} {ticket.subject}
                          </strong>
                        </Link>
                      </td>
                      <td>{ticket.course_title ?? <span className="ops-lms-muted">—</span>}</td>
                      <td>
                        <LmsTicketChips status={ticket.status} priority={ticket.priority} />
                      </td>
                      <td>{ticket.last_from === "admin" ? "LMS team" : ticket.last_from === "creator" ? "You" : <span className="ops-lms-muted">No replies yet</span>}</td>
                      <td>{lmsDate(ticket.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div role="region" aria-labelledby="lms-new-ticket" className="ops-lms-card">
          <h2 id="lms-new-ticket">Raise a ticket</h2>
          <LmsNewTicketForm courses={courses} />
        </div>
      </div>
    </div>
  );
}
