import "server-only";
import { getAuthenticatedUser } from "@/lib/auth";
import { resolvePremiumValidity, type PremiumEntitlementRecord } from "@/lib/premium-entitlement";
import { logServerError } from "@/lib/server-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NAME_MAX_LENGTH, nameError, phoneError } from "@/features/join-team/join-team-fields";
import { CONTACT_FIELDS, type Audience, type ContactField } from "@/features/popups/popup-text";

/**
 * Who opened a popup: not logged in, a logged-in student (Standard) or a Premium student.
 * A logged-in student's name, email and phone come from their account and are never asked or taken from the form.
 * `ask`: the contact rows the popup shows (all three when not logged in, none when logged in).
 */
export type PopupVisitor = {
  audience: Audience;
  /** A logged-in student's details from their account; phone is "" when the account has none. */
  account: Partial<Record<ContactField, string>>;
  ask: ContactField[];
  /** The logged-in student's id (Quick Call saves it on the request). */
  userId?: string;
};

/** When the account has no usable name. */
const STUDENT_NAME = "PGS Student";

const ANONYMOUS: PopupVisitor = { audience: "anonymous", account: {}, ask: [...CONTACT_FIELDS] };

/** The account's phone as the popups write it: +91 98765 43210, or the number alone. */
function phoneOf(dialCode: unknown, phone: unknown): string {
  const number = typeof phone === "string" ? phone.trim() : "";
  if (!number) return "";
  if (number.startsWith("+")) return number;
  const code = typeof dialCode === "string" ? dialCode.trim() : "";
  return code ? `${code.startsWith("+") ? code : `+${code}`} ${number}` : number;
}

export async function resolvePopupVisitor(): Promise<PopupVisitor> {
  const user = await getAuthenticatedUser();
  if (!user) return ANONYMOUS;
  const admin = createSupabaseAdminClient();
  let profile: { full_name?: unknown; dial_code?: unknown; phone?: unknown } | null = null;
  let premium = false;
  try {
    const [profileResult, premiumResult] = await Promise.all([
      admin.from("profiles").select("full_name,dial_code,phone").eq("id", user.id).maybeSingle(),
      admin
        .from("premium_entitlements")
        .select("id,status,source,plan_code,duration_months,approved_at,starts_at,ends_at,revoked_at")
        .eq("student_id", user.id)
        .order("ends_at", { ascending: false })
        .limit(20)
    ]);
    if (profileResult.error) throw profileResult.error;
    if (premiumResult.error) throw premiumResult.error;
    profile = profileResult.data;
    premium = resolvePremiumValidity((premiumResult.data ?? []) as PremiumEntitlementRecord[]).status === "active";
  } catch (error) {
    // Still logged in: Standard words, and the details the account gives.
    logServerError("popup_visitor_read_failed", error);
  }

  // The same cleaning as the popup's own rows (popup-content.ts), so a name like "Dr. Asha" still counts.
  const clean = (value: unknown) => (typeof value === "string" ? value : "").replace(/[^\p{L}\s]/gu, "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX_LENGTH);
  const metadataName = (user.user_metadata as Record<string, unknown> | null)?.full_name;
  const name = [clean(profile?.full_name), clean(metadataName)].find((value) => value && !nameError(value)) ?? STUDENT_NAME;
  const phone = phoneOf(profile?.dial_code, profile?.phone);
  // Owner (2026-12-14): a logged-in student is never asked for name, email or phone.
  // The account's email is the sign-in address; a phone the account does not have is left empty.
  return {
    audience: premium ? "premium" : "standard",
    account: { name, email: (user.email ?? "").trim().toLowerCase(), phone: phone && !phoneError(phone) ? phone : "" },
    ask: [],
    userId: user.id
  };
}
