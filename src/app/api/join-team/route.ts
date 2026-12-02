import { after, NextResponse } from "next/server";
import { validateJoinTeam } from "@/features/join-team/join-team-fields";
import { emailDomainAcceptsMail } from "@/lib/email-domain";
import { readJsonObject } from "@/lib/http";
import { processJoinTeamLead } from "@/lib/join-team-server";
import { consumeRateLimit, logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Zoho + Resend run in after(); give them room beyond the default. */
export const maxDuration = 30;

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(request, 10_000);
  } catch {
    return NextResponse.json({ message: "Invalid submission." }, { status: 400 });
  }

  // Honeypot: real visitors never see or fill this field.
  if (typeof body.website === "string" && body.website.trim()) {
    return NextResponse.json({ message: "Thank you. We will connect with you soon." }, { status: 201 });
  }

  const checked = validateJoinTeam(body);
  if (!checked.ok) {
    return NextResponse.json({ message: "Please check the highlighted fields.", errors: checked.errors }, { status: 422 });
  }
  const lead = checked.value;

  const limit = await consumeRateLimit(request, "public.join-team", lead.email);
  if (!limit.allowed) {
    return NextResponse.json(
      { message: limit.configured ? "Please wait a few minutes before trying again." : "Submissions are temporarily unavailable." },
      { status: limit.configured ? 429 : 503 }
    );
  }

  if (!(await emailDomainAcceptsMail(lead.email))) {
    return NextResponse.json(
      { message: "Please check the highlighted fields.", errors: { email: "This email domain doesn't exist. Check the spelling after @." } },
      { status: 422 }
    );
  }

  let id: string;
  try {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from("website_leads")
      .insert({
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        referral_interest: lead.referralInterest,
        lead_source: "JOIN THE TEAM",
        source_page: lead.sourcePage
      })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("Insert returned no row.");
    id = String(data.id);
  } catch (error) {
    logServerError("join_team_insert_failed", error);
    return NextResponse.json({ message: "We could not save your details. Please try again." }, { status: 503 });
  }

  // Zoho + email never block or fail the visitor's submission; the row is already saved.
  after(() => processJoinTeamLead(id));

  return NextResponse.json({ message: "Thank you. We will connect with you soon.", persisted: true }, { status: 201 });
}
