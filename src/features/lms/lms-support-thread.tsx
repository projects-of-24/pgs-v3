import { lmsDateTime } from "@/features/lms/lms-format";
import { TICKET_PRIORITY_LABELS, TICKET_STATUS_LABELS, ticketChip, type LmsTicketDetail, type LmsTicketPriority, type LmsTicketStatus } from "@/features/lms/lms-support-data";

export function LmsTicketChips({ status, priority }: { status: LmsTicketStatus; priority: LmsTicketPriority }) {
  return (
    <>
      <span className={`ops-lms-chip ops-lms-chip--${ticketChip(status)}`}>{TICKET_STATUS_LABELS[status]}</span>
      {priority !== "normal" ? <span className={`ops-lms-chip ops-lms-chip--priority-${priority}`}>{TICKET_PRIORITY_LABELS[priority]} priority</span> : null}
    </>
  );
}

/** The ticket and its replies, oldest first. Desk replies are tinted. */
export function LmsTicketThread({ ticket, side }: { ticket: LmsTicketDetail; side: "teach" | "desk" }) {
  return (
    <div role="region" aria-labelledby="lms-ticket-thread" className="ops-lms-card">
      <h2 id="lms-ticket-thread">Conversation</h2>
      <ol className="ops-lms-thread">
        <li>
          <small>
            {side === "teach" ? "You" : ticket.creator_name} · {lmsDateTime(ticket.created_at)}
          </small>
          <p>{ticket.details}</p>
        </li>
        {ticket.messages.map((message) => (
          <li key={message.id} className={message.sender_kind === "admin" ? "is-desk" : undefined}>
            <small>
              {message.sender_kind === "admin" ? `${message.sender_name} · LMS team` : side === "teach" ? "You" : message.sender_name} · {lmsDateTime(message.at)}
            </small>
            <p>{message.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
