import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  LMS_ADMIN_MENUS,
  LMS_NAV_KEYS,
  LMS_TEACH_MENUS,
  isLmsNavKey,
  lmsMenuForPath,
  visibleLmsMenus
} from "@/features/lms/lms-menus";
import { cleanLmsName, parseTemplateInput, type CourseTemplate } from "@/features/lms/lms-template";
import {
  UM2_MODULE_TREE,
  UM2_NAV_LEAF_KEYS,
  defaultNavKeysForRole,
  isUm2NavLeafKey,
  leafKeysUnder
} from "@/lib/operations-user-permissions-tree";

const migration = readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261203100000_lms_phase1_foundation.sql"),
  "utf8"
);

const template: CourseTemplate = {
  name: "Default course template",
  description_min_chars: 40,
  outcomes_min: 1,
  outcomes_max: 5,
  who_its_for_required: false,
  thumbnail_required: true,
  default_sections: ["Introduction", "Core lessons", "Project and wrap-up"],
  min_sections: 1,
  min_lessons: 2,
  required_lessons: 1,
  free_preview_required: true,
  exercises_required: false,
  downloads_required: false,
  free_courses_allowed: true,
  minimum_price: 49,
  approval_mode: "any_approver",
  review_frequency: "first_publish_only"
};

describe("LMS menus", () => {
  it("has the 10 OAS teacher menus and 16 admin menus (no User management)", () => {
    expect(LMS_TEACH_MENUS).toHaveLength(10);
    expect(LMS_ADMIN_MENUS).toHaveLength(16);
    expect(new Set(LMS_NAV_KEYS).size).toBe(26);
    expect(LMS_ADMIN_MENUS.some((menu) => /user/i.test(menu.label))).toBe(false);
  });

  it("every key is accepted by the database check and the save function", () => {
    const check = migration.slice(migration.indexOf("staff_nav_grants_nav_key_check check"), migration.indexOf("create or replace function public.manage_staff_nav_grants"));
    const save = migration.slice(migration.indexOf("allowed constant text[]"), migration.indexOf("cleaned text[]"));
    for (const key of LMS_NAV_KEYS) {
      expect(check).toContain(`'${key}'`);
      expect(save).toContain(`'${key}'`);
    }
  });

  it("Super Admin sees all; others only their ticks", () => {
    expect(visibleLmsMenus([], true).size).toBe(26);
    expect([...visibleLmsMenus(["ops-students", "lms-teach-courses", "lms-bogus"], false)]).toEqual(["lms-teach-courses"]);
    expect(visibleLmsMenus([], false).size).toBe(0);
  });

  it("finds the menu for a path by the longest match", () => {
    expect(lmsMenuForPath("/ops/lms/teach")?.key).toBe("lms-teach-dashboard");
    expect(lmsMenuForPath("/ops/lms/teach/courses/abc")?.key).toBe("lms-teach-courses");
    expect(lmsMenuForPath("/ops/lms/admin/categories")?.key).toBe("lms-admin-categories");
    expect(lmsMenuForPath("/ops/students")).toBeNull();
  });
});

describe("Edit Permissions tree", () => {
  it("adds LMS (Creator) and LMS (Admin) branches with every LMS key", () => {
    const creator = UM2_MODULE_TREE.find((node) => node.id === "lms-creator");
    const admin = UM2_MODULE_TREE.find((node) => node.id === "lms-admin");
    expect(creator && leafKeysUnder(creator)).toHaveLength(10);
    expect(admin && leafKeysUnder(admin)).toHaveLength(16);
    for (const key of LMS_NAV_KEYS) {
      expect(isUm2NavLeafKey(key)).toBe(true);
      expect(UM2_NAV_LEAF_KEYS).toContain(key);
    }
  });

  it("never gives LMS menus as a role default", () => {
    for (const role of ["admin", "super_admin", "mentor", "read_only_staff"] as const) {
      expect([...defaultNavKeysForRole(role)].some(isLmsNavKey)).toBe(false);
    }
  });
});

describe("Course template input", () => {
  it("accepts a valid partial change", () => {
    expect(parseTemplateInput({ min_sections: 3, minimum_price: 49.99, approval_mode: "super_admin_only" }, template)).toEqual({
      ok: true,
      values: { min_sections: 3, minimum_price: 49.99, approval_mode: "super_admin_only" }
    });
  });

  it("trims default sections and drops empty ones", () => {
    const result = parseTemplateInput({ default_sections: [" Intro ", "", "Wrap-up"] }, template);
    expect(result).toEqual({ ok: true, values: { default_sections: ["Intro", "Wrap-up"] } });
  });

  it("refuses wrong types, ranges and unknown fields", () => {
    const result = parseTemplateInput(
      { min_sections: 0, min_lessons: "3", thumbnail_required: "yes", approval_mode: "auto", minimum_price: 1.234, is_deleted: true },
      template
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(
        ["_", "approval_mode", "min_lessons", "min_sections", "minimum_price", "thumbnail_required"].sort()
      );
    }
  });

  it("checks from/to and required lessons against the saved values", () => {
    const outcomes = parseTemplateInput({ outcomes_min: 6 }, template);
    expect(outcomes.ok === false && outcomes.errors.outcomes_max).toBeTruthy();
    const lessons = parseTemplateInput({ required_lessons: 3 }, template);
    expect(lessons.ok === false && lessons.errors.required_lessons).toBeTruthy();
  });
});

describe("Category / level names", () => {
  it("trims and collapses spaces", () => {
    expect(cleanLmsName("  Study   abroad ", "category")).toEqual({ ok: true, name: "Study abroad" });
  });

  it("refuses blank and long names", () => {
    expect(cleanLmsName("   ", "level").ok).toBe(false);
    expect(cleanLmsName("x".repeat(61), "category").ok).toBe(false);
    expect(cleanLmsName(42, "category").ok).toBe(false);
  });
});
