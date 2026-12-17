import { redirect } from "next/navigation";
import { requireAuthenticatedUser } from "@/lib/auth";
import { cmsMetadata } from "@/lib/cms-metadata";

export async function generateMetadata() { return cmsMetadata('change-password'); }
/**
 * Changing a password now confirms with an emailed code, from My profile (src/features/login/change-password-dialog.tsx).
 * The legacy form (PublicLegacyPage slug="change-password", src/legacy/generated/change-password) is kept, unused.
 */
export default async function ChangePasswordPage() {
  await requireAuthenticatedUser("/change_password");
  redirect("/student/profile?changePassword=1");
}
