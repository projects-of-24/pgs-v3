import Link from "next/link";
import { AdminJoinTeamTable, type JoinTeamLeadRow } from "@/components/admin-join-team-table";
import { AdminLeadTable } from "@/components/admin-lead-table";
import { AdminPageHeader } from "@/components/admin-page-header";
import { can,requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
const types={enquiries:{table:"enquiries",label:"Contact / enquiries"},leads:{table:"lead_submissions",label:"Modal leads"},journeys:{table:"study_journey_enquiries",label:"Study journeys"},subscriptions:{table:"deadline_subscriptions",label:"Deadline subscriptions"}} as const;
const JOIN_TEAM="join-team";
const tabs:Array<[string,string]>=[...Object.entries(types).map(([key,value])=>[key,value.label] as [string,string]),[JOIN_TEAM,"Join the team"]];
export default async function LeadsPage({searchParams}:{searchParams:Promise<{type?:string;status?:string}>}){const context=await requireStaffPermission("leads.read");const filters=await searchParams;const supabase=await createSupabaseServerClient();const nav=(current:string)=><nav className="ops-tabs" aria-label="Lead types">{tabs.map(([key,label])=><Link aria-current={key===current?"page":undefined} href={`/ops/leads?type=${key}`} key={key}>{label}</Link>)}</nav>;
  if(filters.type===JOIN_TEAM){
    const {data}=await supabase.from("website_leads").select("id,name,email,phone,referral_interest").order("created_at",{ascending:false}).limit(200);
    return <main className="ops-page"><AdminPageHeader eyebrow="Leads / Enquiries" title="Join the team" description="People who submitted the footer Join the Team popup."/>{nav(JOIN_TEAM)}<AdminJoinTeamTable rows={(data??[]) as JoinTeamLeadRow[]}/></main>;
  }
  const type=(filters.type&&filters.type in types?filters.type:"enquiries") as keyof typeof types;const definition=types[type];let query=supabase.from(definition.table).select("*").order("created_at",{ascending:false}).limit(200);if(filters.status)query=query.eq("status",filters.status);const {data}=await query;return <main className="ops-page"><AdminPageHeader eyebrow="Leads / Enquiries" title={definition.label} description="Triage works independently of Zoho. Provider synchronization remains a fail-safe outbox adapter."/>{nav(type)}<div className="ops-toolbar"><form method="get"><input type="hidden" name="type" value={type}/><select name="status" defaultValue={filters.status??""}><option value="">All statuses</option><option value="new">New</option><option value="in_progress">In progress</option><option value="closed">Closed</option><option value="active">Active</option><option value="unsubscribed">Unsubscribed</option></select><button>Filter</button></form></div><AdminLeadTable type={type} rows={(data??[]) as Array<Record<string,unknown>>} canManage={can(context,"leads.manage")}/></main>}
