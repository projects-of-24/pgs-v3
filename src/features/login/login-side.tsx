import { PERK_ICON } from "./login-icons";
import type { LoginRole } from "./login-card";

/** The purple side, words from the approved canvas (17 Dec 2026). Guardian reuses the student side. */
const SIDES: Record<LoginRole, { badge: string; shout: string; lead: string; perksTitle: string; perks: Array<[string, string]>; stat?: string; foot: string }> = {
  student: {
    badge: "#PGS STUDENT",
    shout: "ACCESS YOUR\n#PGS ACCOUNT",
    lead: "Your study-abroad and medical pathway, in one place.",
    perksTitle: "What you get as a member",
    perks: [["star", "Exclusive Scholarship Alerts"], ["cap", "Personalized University Matching"], ["chart", "Application Tracking Dashboard"], ["phone", "Priority Expert Consultation"]],
    stat: "98%",
    foot: "of our medical aspirants achieved their USMLE, PLAB and AMC goals."
  },
  guardian: {
    badge: "#PGS GUARDIAN",
    shout: "FOLLOW THEIR\n#PGS JOURNEY",
    lead: "See your student's progress, in one place.",
    perksTitle: "What you can see",
    perks: [["chart", "Progress Tracking"], ["doc", "Documents"], ["calendar", "Calls & Sessions"], ["phone", "Talk to the PGS team"]],
    foot: "Guardians see only the students linked to them."
  },
  mentor: {
    badge: "#PGS MENTOR",
    shout: "MENTOR\nWORKSPACE",
    lead: "Guide your students from first call to final offer.",
    perksTitle: "Your workspace",
    perks: [["people", "My Students"], ["calendar", "Calls & Sessions"], ["doc", "Document Reviews"], ["chart", "Progress Tracking"]],
    foot: "Mentors see only the students assigned to them."
  },
  admin: {
    badge: "#PGS ADMIN",
    shout: "PGS ADMIN\nPANEL",
    lead: "Leads, calls, students and content, in one place.",
    perksTitle: "Manage",
    perks: [["inbox", "Leads"], ["phone", "Booking Calls"], ["people", "Students & Mentors"], ["grid", "Popups & CMS"]],
    foot: "Admin accounts are created by the Super Admin. There is no public sign-up."
  }
};

export function LoginSide({ role }: { role: LoginRole }) {
  const side = SIDES[role];
  return (
    <section className="pgs-login__side" aria-label={side.badge}>
      <span className="pgs-login__badge">{side.badge}</span>
      <p className="pgs-login__shout">{side.shout}</p>
      <p className="pgs-login__lead">{side.lead}</p>
      <div>
        <p className="pgs-login__perks-title">{side.perksTitle}</p>
        <ul className="pgs-login__perks">
          {side.perks.map(([icon, label]) => {
            const Icon = PERK_ICON[icon]!;
            return <li key={label}><Icon />{label}</li>;
          })}
        </ul>
      </div>
      <p className="pgs-login__foot">{side.stat ? <strong>{side.stat}</strong> : null}<span>{side.foot}</span></p>
    </section>
  );
}

const PHONE_TITLE: Record<LoginRole, string> = {
  student: "PGS Student Portal",
  guardian: "PGS Guardian Portal",
  mentor: "PGS Mentor Workspace",
  admin: "PGS Admin Portal"
};

/** Phones only (OAS phone card, owner 17 Dec 2026): the purple bar on top of the card, in place of the purple side. */
export function LoginPhoneBar({ role }: { role: LoginRole }) {
  return (
    <div className="pgs-login__phonebar pgs-login__phone" aria-hidden="true">
      <span className="pgs-login__phonebar-logo">#PGS</span>
      <span className="pgs-login__phonebar-title">{PHONE_TITLE[role]}</span>
    </div>
  );
}
