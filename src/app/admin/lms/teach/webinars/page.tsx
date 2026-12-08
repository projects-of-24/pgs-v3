import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { listWebinarSignups, loadTeachWebinars } from "@/features/lms/lms-community-data";
import { LmsWebinarCancel, LmsWebinarForm, LmsWebinarOpen } from "@/features/lms/lms-community-widgets";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { LmsWebinarCard } from "@/features/lms/lms-webinar-card";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

export default async function LmsTeachWebinarsPage({ searchParams }: { searchParams: Promise<{ edit?: string; signups?: string; saved?: string }> }) {
  await requireLmsMenuPage("lms-teach-webinars");
  const params = await searchParams;
  const { webinars, courses } = await loadTeachWebinars();
  const editing = webinars.find((w) => w.id === params.edit && w.status === "pending_approval");
  const openId = webinars.some((w) => w.id === params.signups) ? (params.signups as string) : null;
  const signups = openId ? await listWebinarSignups(openId) : null;
  const upcoming = webinars.filter((w) => !w.over && w.status !== "cancelled" && w.status !== "rejected").reverse();
  const past = webinars.filter((w) => !upcoming.includes(w));

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Creator)"
        title="Webinars"
        description="Schedule free live sessions for learners. Each waits for the LMS team's approval; once approved it can only be cancelled, since learners may have signed up."
      />
      <div className="ops-lms">
        <p className="ops-lms-note" role="note">
          Once approved, your webinar is set up on Zoho Meeting with you as host, and you get the start link by email. Learners get their join link and reminders 24 hours, 1 hour and 5 minutes before.
        </p>
        {params.saved ? (
          <p className="ops-lms-status ops-lms-status--ok" role="status">
            Saved. It waits for approval.
          </p>
        ) : null}

        <div role="region" aria-labelledby="lms-wb-form" className="ops-lms-card">
          <h2 id="lms-wb-form">{editing ? `Change "${editing.title}"` : "Schedule a webinar"}</h2>
          <LmsWebinarForm key={editing?.id ?? "new"} courses={courses} webinar={editing} />
        </div>

        <div role="region" aria-labelledby="lms-wb-upcoming" className="ops-lms-card">
          <h2 id="lms-wb-upcoming">Coming up</h2>
          {upcoming.length === 0 ? (
            <p className="ops-lms-empty">Nothing coming up. Schedule one above.</p>
          ) : (
            <ul className="ops-lms-webinars">
              {upcoming.map((webinar) => (
                <LmsWebinarCard
                  key={webinar.id}
                  webinar={webinar}
                  side="teach"
                  base="/ops/lms/teach/webinars"
                  signups={webinar.id === openId ? signups : null}
                  actions={
                    <>
                      <LmsWebinarOpen webinar={webinar} side="teach" />
                      {webinar.status === "pending_approval" ? (
                        <Link className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }} href={`/ops/lms/teach/webinars?edit=${webinar.id}`}>
                          Change
                        </Link>
                      ) : null}
                      <LmsWebinarCancel webinar={webinar} side="teach" />
                    </>
                  }
                />
              ))}
            </ul>
          )}
        </div>

        {past.length ? (
          <div role="region" aria-labelledby="lms-wb-past" className="ops-lms-card">
            <h2 id="lms-wb-past">Past, cancelled and not approved</h2>
            <ul className="ops-lms-webinars">
              {past.map((webinar) => (
                <LmsWebinarCard key={webinar.id} webinar={webinar} side="teach" base="/ops/lms/teach/webinars" signups={webinar.id === openId ? signups : null} />
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
