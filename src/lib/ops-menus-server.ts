import "server-only";
import { loadStaffNavGrants } from "@/lib/operations-staff-access-server";
import { getStaffContext, type StaffContext } from "@/lib/staff-auth";
import type { Um2AdminNavLeafKey } from "@/lib/operations-user-permissions-tree";

/**
 * Leads, Popups and Booking Calls (owner, 16 Dec 2026): a Super Admin always has them; anyone else only when the
 * Super Admin ticks them in Edit Permissions (staff_nav_grants). No role has them by default. The database checks
 * the same tick (private.has_ops_menu, migration 20261230110000_ops_menu_grants.sql).
 * Returns the signed-in staff member when they have the menu, else null (callers answer 404).
 */
export async function staffWithOpsMenu(menu: Um2AdminNavLeafKey): Promise<StaffContext | null> {
  const context = await getStaffContext();
  if (!context) return null;
  if (context.roles.includes("super_admin")) return context;
  const grants = await loadStaffNavGrants(context.user.id).catch(() => [] as string[]);
  return grants.includes(menu) ? context : null;
}
