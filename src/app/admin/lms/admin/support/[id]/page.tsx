import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { lmsDateTime } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { loadLmsTicket } from "@/features/lms/lms-support-data";
import { LmsTicketChips, LmsTicketThread } from "@/features/lms/lms-support-thread";
import { LmsDeskTicketControls, LmsTicketReplyForm } from "@/features/lms/lms-support-widgets";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LmsSupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireLmsMenuPage("lms-admin-support");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const ticket = await loadLmsTicket(id);
  if (!ticket) notFound();
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow={`LMS (Admin) · Support desk · #${ticket.number}`}
        title={ticket.subject}
        description={`From ${ticket.creator_name}${ticket.creator_email ? ` (${ticket.creator_email})` : ""}${ticket.course_title ? ` about "${ticket.course_title}"` : ""}.`}
        actions={
          <Link href="/ops/lms/admin/support" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
            Back to desk
          </Link>
        }
      />
      <div className="ops-lms ops-lms-editor">
        <div className="ops-lms-editor-grid">
          <div style={{ display: "grid", gap: 20, alignContent: "start", minWidth: 0 }}>
            <LmsTicketThread ticket={ticket} side="desk" />
            <div role="region" aria-label="Reply" className="ops-lms-card">
              <LmsTicketReplyForm ticketId={ticket.id} side="desk" status={ticket.status} />
            </div>
          </div>
          <aside className="ops-lms-card ops-lms-checklist" aria-labelledby="lms-ticket-side">
            <h2 id="lms-ticket-side">Ticket</h2>
            <p className="ops-lms-meta">
              <LmsTicketChips status={ticket.status} priority={ticket.priority} />
            </p>
            <p className="ops-lms-meta">Raised {lmsDateTime(ticket.created_at)}</p>
            <p className="ops-lms-meta">{ticket.assigned_name ? `Handled by ${ticket.assigned_name}` : "Nobody has taken it yet."}</p>
            {ticket.course_id ? (
              <p className="ops-lms-meta">
                <Link href={`/ops/lms/admin/courses/${ticket.course_id}`}>Open the course</Link>
              </p>
            ) : null}
            <LmsDeskTicketControls ticketId={ticket.id} status={ticket.status} priority={ticket.priority} assignedToMe={ticket.assigned_to === context.user.id} />
          </aside>
        </div>
      </div>
    </div>
  );
}
