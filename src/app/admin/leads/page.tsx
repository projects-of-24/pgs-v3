import Link from "next/link";
import { AdminJoinTeamTable, type JoinTeamLeadRow } from "@/components/admin-join-team-table";
import { AdminLeadTable } from "@/components/admin-lead-table";
import { AdminPageHeader } from "@/components/admin-page-header";
import { AdminPopupLeadsTable, type PopupLeadRow } from "@/components/admin-popup-leads-table";
import { notFound } from "next/navigation";
import { staffWithOpsMenu } from "@/lib/ops-menus-server";
import { can } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
/** Not in the tabs (owner, 2026-12-11). Their forms still save here: open /ops/leads?type=enquiries, leads, journeys or subscriptions. */
const types={enquiries:{table:"enquiries",label:"Contact / enquiries"},leads:{table:"lead_submissions",label:"Modal leads"},journeys:{table:"study_journey_enquiries",label:"Study journeys"},subscriptions:{table:"deadline_subscriptions",label:"Deadline subscriptions"}} as const;
const JOIN_TEAM="join-team";
/** The website popups. `answers`: column → heading, after name, email and phone. */
const POPUP_LEADS:Record<string,{table:string;label:string;description:string;answers:Record<string,string>;leadSource?:string}>={
  "loan-check":{table:"loan_leads",label:"Loan check",description:"People who submitted the Check Your Eligibility popup on the Finance page.",answers:{aiming:"Aiming to sort out",country:"Study country"}},
  "apply-pgs":{table:"apply_pgs_leads",label:"Apply with PGS",description:"People who submitted the “apply with #PGS” popup on the Scholarship page.",answers:{planning_to_study:"Planning to study"}},
  scholarship:{table:"scholarship_leads",label:"Scholarship",description:"People who submitted the “Let’s Find Your Scholarships” popup on the Scholarship page.",answers:{country:"Country aiming for",course_level:"Course level"}},
  "medical-finance":{table:"medical_finance_leads",label:"Medical finance",description:"People who submitted the “Request it here” popup on the USMLE, PLAB and AMC pages.",answers:{prep_stage:"Describes them best"}},
  "financial-blueprint":{table:"financial_leads",label:"Financial blueprint",description:"People who submitted the “Request it here” popup on the Explore Countries page.",answers:{study_stage:"Describes them best"}},
  partnership:{table:"partnership_leads",label:"Partnership",description:"People who submitted the “Partner With Us” popup on the University Tie-up page.",answers:{aiming:"Aiming to sort out"}},
  "rotation-enquiry":{table:"rotation_enquiry_leads",label:"Rotation enquiry",description:"People who submitted the “Secure Your Spot Now” popup on the USMLE Rotation page.",answers:{aiming:"Aiming to sort out",describes_best:"Describes them best"}},
  "rotation-documents":{table:"rotation_document_leads",label:"Rotation documents",description:"People who submitted the “Request it here” popup on the USMLE Rotation page.",answers:{describes_best:"Describes them best"}},
  "quick-call":{table:"call_leads",leadSource:"QUICK CALL",label:"Quick call",description:"Everyone who started a quick call from “Set Up a Quick Call”. Not booked: they never picked a slot, so no Zoho CRM lead was made. Booked calls are in Booking Calls.",answers:{audience:"Type",source_page:"From page",booked:"Booked",created_at:"Asked on"}},
  "premium-journey-call":{table:"call_leads",leadSource:"PREMIUM JOURNEY QUICK CALL",label:"Premium journey call",description:"Everyone who started a quick call from “Start Your #purplePremium Journey” on the Non-Medical Premium page (lead source PREMIUM JOURNEY QUICK CALL). Not booked: they never picked a slot, so no Zoho CRM lead was made. Booked calls are in Booking Calls.",answers:{audience:"Type",source_page:"From page",booked:"Booked",created_at:"Asked on"}},
  "schedule-now-call":{table:"call_leads",leadSource:"SCHEDULE NOW CALL",label:"Schedule now call",description:"Everyone who started a call from “Schedule Now” in the Meet + Greet card on the USMLE, PLAB, AMC and non-medical Premium pages (lead source SCHEDULE NOW CALL). Not booked: they never picked a slot, so no Zoho CRM lead was made. Booked calls are in Booking Calls.",answers:{audience:"Type",source_page:"From page",booked:"Booked",created_at:"Asked on"}},
  "feed-book-appointment":{table:"call_leads",leadSource:"FEED BOOK APPOINTMENT",label:"Feed book appointment",description:"Everyone who started a call from “Book Your Appointment today” in the #helpHub card on the student Feed (lead source FEED BOOK APPOINTMENT). Not booked: they never picked a slot, so no Zoho CRM lead was made. Booked calls are in Booking Calls.",answers:{audience:"Type",source_page:"From page",booked:"Booked",created_at:"Asked on"}},
  "scholarship-call":{table:"call_leads",leadSource:"SCHOLARSHIP CALL",label:"Scholarship call",description:"Everyone who started a call from “Book Your Free Scholarship Call” (lead source SCHOLARSHIP CALL). Not booked: they never picked a slot, so no Zoho CRM lead was made. Booked calls are in Booking Calls.",answers:{audience:"Type",source_page:"From page",booked:"Booked",created_at:"Asked on"}}
};
/** Call rows (Quick call, Premium journey call, Schedule now call, Scholarship call) read as words. */
const asked=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
function readable(type:string,rows:Array<Record<string,unknown>>){
  if(POPUP_LEADS[type]?.table!=="call_leads")return rows;
  return rows.map((row)=>({...row,audience:row.audience==="standard"?"Logged in":"Not logged in",booked:row.booked?"Booked":"Not booked",created_at:typeof row.created_at==="string"?asked.format(new Date(row.created_at)):""}));
}
const tabs:Array<[string,string]>=[[JOIN_TEAM,"Join the team"],...Object.entries(POPUP_LEADS).map(([key,value])=>[key,value.label] as [string,string])];
export default async function LeadsPage({searchParams}:{searchParams:Promise<{type?:string;status?:string}>}){const context=await staffWithOpsMenu("ops-leads");if(!context)notFound();const filters=await searchParams;const supabase=await createSupabaseServerClient();const nav=(current:string)=><nav className="ops-tabs" aria-label="Lead types">{tabs.map(([key,label])=><Link aria-current={key===current?"page":undefined} href={`/ops/leads?type=${key}`} key={key}>{label}</Link>)}</nav>;
  const older=filters.type&&Object.hasOwn(types,filters.type)?filters.type as keyof typeof types:undefined;
  const popup=filters.type&&Object.hasOwn(POPUP_LEADS,filters.type)?POPUP_LEADS[filters.type]:undefined;
  if(!older&&!popup){
    const {data}=await supabase.from("join_team_leads").select("id,name,email,phone,referral_interest").order("created_at",{ascending:false}).limit(200);
    return <main className="ops-page"><AdminPageHeader eyebrow="Leads / Enquiries" title="Join the team" description="People who submitted the footer Join the Team popup."/>{nav(JOIN_TEAM)}<AdminJoinTeamTable rows={(data??[]) as JoinTeamLeadRow[]}/></main>;
  }
  if(filters.type&&popup){
    let query=supabase.from(popup.table).select(["id","name","email","phone",...Object.keys(popup.answers)].join(",")).order("created_at",{ascending:false}).limit(200);
    if(popup.leadSource)query=query.eq("lead_source",popup.leadSource);
    const {data}=await query;
    return <main className="ops-page"><AdminPageHeader eyebrow="Leads / Enquiries" title={popup.label} description={popup.description}/>{nav(filters.type)}<AdminPopupLeadsTable rows={readable(filters.type,(data??[]) as unknown as Array<Record<string,unknown>>) as PopupLeadRow[]} answers={popup.answers} empty={`No ${popup.label} leads yet. They appear here when someone submits the popup.`}/></main>;
  }
  const type=older??"enquiries";const definition=types[type];let query=supabase.from(definition.table).select("*").order("created_at",{ascending:false}).limit(200);if(filters.status)query=query.eq("status",filters.status);const {data}=await query;return <main className="ops-page"><AdminPageHeader eyebrow="Leads / Enquiries" title={definition.label} description="Triage works independently of Zoho. Provider synchronization remains a fail-safe outbox adapter."/>{nav(type)}<div className="ops-toolbar"><form method="get"><input type="hidden" name="type" value={type}/><select name="status" defaultValue={filters.status??""}><option value="">All statuses</option><option value="new">New</option><option value="in_progress">In progress</option><option value="closed">Closed</option><option value="active">Active</option><option value="unsubscribed">Unsubscribed</option></select><button>Filter</button></form></div><AdminLeadTable type={type} rows={(data??[]) as Array<Record<string,unknown>>} canManage={can(context,"leads.manage")}/></main>}
