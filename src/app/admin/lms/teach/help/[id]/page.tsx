import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { loadLmsTicket } from "@/features/lms/lms-support-data";
import { LmsTicketChips, LmsTicketThread } from "@/features/lms/lms-support-thread";
import { LmsTicketCloseButton, LmsTicketReplyForm } from "@/features/lms/lms-support-widgets";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LmsHelpTicketPage({ params }: { params: Promise<{ id: string }> }) {
  await requireLmsMenuPage("lms-teach-help");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const ticket = await loadLmsTicket(id);
  // The Support desk can open any ticket, but this page is only for the creator's own.
  if (!ticket || !ticket.is_mine) notFound();
  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow={`LMS (Creator) · Help and support · #${ticket.number}`}
        title={ticket.subject}
        description={ticket.course_title ? `About "${ticket.course_title}".` : "Not about one course."}
        actions={
          <Link href="/ops/lms/teach/help" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
            All tickets
          </Link>
        }
      />
      <div className="ops-lms">
        <div className="ops-lms-card ops-lms-admin-bar">
          <LmsTicketChips status={ticket.status} priority={ticket.priority} />
          <span className="ops-lms-muted">{ticket.assigned_name ? `Handled by ${ticket.assigned_name}` : "Waiting for the LMS team"}</span>
          {ticket.status !== "closed" ? (
            <span style={{ marginLeft: "auto" }}>
              <LmsTicketCloseButton ticketId={ticket.id} />
            </span>
          ) : null}
        </div>
        <LmsTicketThread ticket={ticket} side="teach" />
        <div role="region" aria-label="Reply" className="ops-lms-card">
          <LmsTicketReplyForm ticketId={ticket.id} side="teach" status={ticket.status} />
        </div>
      </div>
    </div>
  );
}
