import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  defaultNavKeysForRole,
  isUm2NavLeafKey,
  leafKeysUnder,
  UM2_ADMIN_NAV_LEAF_KEYS,
  UM2_MODULE_TREE
} from "@/lib/operations-user-permissions-tree";

const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261230110000_ops_menu_grants.sql"), "utf8");

describe("Leads, Popups and Booking Calls menus", () => {
  it("are ticks in Edit Permissions", () => {
    const node = UM2_MODULE_TREE.find((entry) => entry.id === "ops-admin-menus");
    expect(node && leafKeysUnder(node)).toEqual(["ops-leads", "ops-popups", "ops-booking-calls"]);
    for (const key of UM2_ADMIN_NAV_LEAF_KEYS) expect(isUm2NavLeafKey(key)).toBe(true);
  });

  it("are never a role default", () => {
    for (const role of ["super_admin", "admin", "mentor", "read_only_staff"] as const) {
      const defaults = defaultNavKeysForRole(role);
      for (const key of UM2_ADMIN_NAV_LEAF_KEYS) expect(defaults.has(key)).toBe(false);
    }
  });

  it("are accepted by the database check and the save function, and checked by has_ops_menu", () => {
    const check = migration.slice(migration.indexOf("staff_nav_grants_nav_key_check check"), migration.search(/create or replace function public\.manage_staff_nav_grants/i));
    const save = migration.slice(migration.indexOf("allowed constant text[]"), migration.indexOf("cleaned text[]"));
    const has = migration.slice(migration.indexOf("function private.has_ops_menu"));
    for (const key of UM2_ADMIN_NAV_LEAF_KEYS) {
      expect(check).toContain(`'${key}'`);
      expect(save).toContain(`'${key}'`);
      expect(has).toContain(`'${key}'`);
    }
  });
});
