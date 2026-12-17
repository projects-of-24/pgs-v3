import { redirect } from "next/navigation";
import { requireStaffPermission } from "@/lib/staff-auth";

/**
 * Change password is a pop-up on My profile now, confirmed with an emailed code
 * (src/features/login/change-password-dialog.tsx). OpsChangePasswordForm is kept, unused.
 */
export default async function StudioChangePasswordPage() {
  await requireStaffPermission("overview.read");
  redirect("/studio/profile?changePassword=1");
}
