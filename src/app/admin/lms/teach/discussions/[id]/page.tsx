import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { DISCUSSION_STATUS } from "@/features/lms/lms-community";
import { loadDiscussion } from "@/features/lms/lms-community-data";
import { LmsDiscussionCloseButton, LmsDiscussionReplyForm } from "@/features/lms/lms-community-widgets";
import { lmsDateTime } from "@/features/lms/lms-format";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LmsTeachDiscussionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireLmsMenuPage("lms-teach-discussions");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const question = await loadDiscussion(id);
  if (!question) notFound();
  const status = DISCUSSION_STATUS[question.status];

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator) · Discussions"
        title={question.title || "Question"}
        description={`${question.course_title}${question.lesson_title ? ` · Lesson: ${question.lesson_title}` : " · The whole course"}`}
        actions={
          <Link href="/ops/lms/teach/discussions" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
            All questions
          </Link>
        }
      />
      <div className="ops-lms">
        <div className="ops-lms-card ops-lms-meta">
          <span className={`ops-lms-chip ops-lms-chip--${status.chip}`}>{status.label}</span>
          <span>
            Asked by <strong>{question.student_name}</strong>
            {question.pgs_code ? ` (${question.pgs_code})` : ""} · {lmsDateTime(question.created_at)}
          </span>
          <LmsDiscussionCloseButton id={question.id} closed={question.status === "closed"} />
        </div>
        <div role="region" aria-labelledby="lms-dq-thread" className="ops-lms-card">
          <h2 id="lms-dq-thread">Conversation</h2>
          <ol className="ops-lms-thread">
            <li>
              <small>
                {question.student_name} · {lmsDateTime(question.created_at)}
              </small>
              <p>{question.body}</p>
            </li>
            {question.replies.map((reply) => (
              <li key={reply.id} className={reply.sender_kind === "creator" ? "is-desk" : undefined}>
                <small>
                  {reply.sender_kind === "creator" ? "You" : reply.name} · {lmsDateTime(reply.at)}
                </small>
                <p>{reply.body}</p>
              </li>
            ))}
          </ol>
        </div>
        <div role="region" aria-label="Reply" className="ops-lms-card">
          <LmsDiscussionReplyForm id={question.id} status={question.status} />
        </div>
      </div>
    </div>
  );
}
