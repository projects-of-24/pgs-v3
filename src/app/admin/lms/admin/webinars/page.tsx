import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { listWebinarSignups, loadAdminWebinars } from "@/features/lms/lms-community-data";
import { LmsWebinarCancel, LmsWebinarDecision, LmsWebinarOpen, LmsWebinarZohoRetry } from "@/features/lms/lms-community-widgets";
import { requireLmsMenuPage } from "@/features/lms/lms-server";
import { LmsWebinarCard } from "@/features/lms/lms-webinar-card";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "waiting", label: "Waiting" },
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
  { key: "rejected", label: "Not approved" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" }
] as const;
type View = (typeof VIEWS)[number]["key"];

export default async function LmsAdminWebinarsPage({ searchParams }: { searchParams: Promise<{ view?: string; signups?: string }> }) {
  const context = await requireLmsMenuPage("lms-admin-webinars");
  const params = await searchParams;
  const view: View = VIEWS.some((item) => item.key === params.view) ? (params.view as View) : "waiting";
  const { webinars, counts } = await loadAdminWebinars(view);
  const openId = webinars.some((w) => w.id === params.signups) ? (params.signups as string) : null;
  const signups = openId ? await listWebinarSignups(openId) : null;
  const base = `/ops/lms/admin/webinars?view=${view}`;

  return (
    <div className="ops-page">
      <AdminPageHeader
        eyebrow="LMS (Admin) · Content"
        title="Webinars"
        description="Creators' live sessions wait here for approval before learners can sign up. Turning one down needs a reason the creator sees."
      />
      <div className="ops-lms">
        <p className="ops-lms-note" role="note">
          Approving a webinar sets it up on Zoho Meeting automatically, and cancelling one deletes it there. If a card says it was not sent to Zoho, use Retry Zoho.
        </p>
        <div role="region" aria-label="Webinars" className="ops-lms-card">
          <nav className="ops-lms-tabs" aria-label="Webinar views">
            {VIEWS.map((item) => (
              <Link key={item.key} href={`/ops/lms/admin/webinars?view=${item.key}`} className="ops-lms-tab" aria-current={item.key === view ? "page" : undefined}>
                {item.label} ({counts[item.key] ?? 0})
              </Link>
            ))}
          </nav>
          {webinars.length === 0 ? (
            <p className="ops-lms-empty">{view === "waiting" ? "Nothing waiting. All caught up." : "No webinars here."}</p>
          ) : (
            <ul className="ops-lms-webinars">
              {webinars.map((webinar) => (
                <LmsWebinarCard
                  key={webinar.id}
                  webinar={webinar}
                  side="admin"
                  base={base}
                  signups={webinar.id === openId ? signups : null}
                  actions={
                    <>
                      <LmsWebinarOpen webinar={webinar} side="admin" />
                      <LmsWebinarDecision webinar={webinar} own={webinar.creator_id === context.user.id && !context.roles.includes("super_admin")} />
                      {webinar.status === "scheduled" ? <LmsWebinarCancel webinar={webinar} side="admin" /> : null}
                      <LmsWebinarZohoRetry webinar={webinar} />
                    </>
                  }
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
