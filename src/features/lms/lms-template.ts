/**
 * Course template fields (OAS course_templates). Shared by the API (validation) and the form.
 * Limits mirror the checks in supabase/migrations/20261203100000_lms_phase1_foundation.sql.
 */

export type CourseTemplate = {
  name: string;
  description_min_chars: number;
  outcomes_min: number;
  outcomes_max: number;
  who_its_for_required: boolean;
  thumbnail_required: boolean;
  default_sections: string[];
  min_sections: number;
  min_lessons: number;
  required_lessons: number;
  free_preview_required: boolean;
  exercises_required: boolean;
  downloads_required: boolean;
  free_courses_allowed: boolean;
  minimum_price: number;
  approval_mode: "any_approver" | "super_admin_only";
  review_frequency: "first_publish_only" | "every_change" | "never";
};

export type TemplateField = keyof CourseTemplate;

type IntSpec = { kind: "int"; min: number; max: number; label: string };
type BoolSpec = { kind: "bool"; label: string };
type ChoiceSpec = { kind: "choice"; options: readonly string[]; label: string };
type Spec = IntSpec | BoolSpec | ChoiceSpec | { kind: "name"; label: string } | { kind: "sections"; label: string } | { kind: "price"; label: string };

export const TEMPLATE_SPEC: Record<TemplateField, Spec> = {
  name: { kind: "name", label: "Template name" },
  description_min_chars: { kind: "int", min: 0, max: 5000, label: "Description at least (characters)" },
  outcomes_min: { kind: "int", min: 0, max: 20, label: "What you'll learn: from" },
  outcomes_max: { kind: "int", min: 1, max: 20, label: "What you'll learn: to" },
  who_its_for_required: { kind: "bool", label: "\"Who it's for\" required" },
  thumbnail_required: { kind: "bool", label: "Thumbnail required" },
  default_sections: { kind: "sections", label: "Default sections" },
  min_sections: { kind: "int", min: 1, max: 50, label: "Minimum sections" },
  min_lessons: { kind: "int", min: 1, max: 500, label: "Minimum lessons" },
  required_lessons: { kind: "int", min: 0, max: 500, label: "Required lessons" },
  free_preview_required: { kind: "bool", label: "Free preview lesson required" },
  exercises_required: { kind: "bool", label: "Exercises required" },
  downloads_required: { kind: "bool", label: "Downloads required" },
  free_courses_allowed: { kind: "bool", label: "Free courses allowed" },
  minimum_price: { kind: "price", label: "Minimum price (₹)" },
  approval_mode: { kind: "choice", options: ["any_approver", "super_admin_only"], label: "Who approves" },
  review_frequency: {
    kind: "choice",
    options: ["first_publish_only", "every_change", "never"],
    label: "When courses are reviewed"
  }
};

export const APPROVAL_MODE_LABELS: Record<CourseTemplate["approval_mode"], string> = {
  any_approver: "Anyone with the Review queue menu",
  super_admin_only: "Super Admin only"
};

export const REVIEW_FREQUENCY_LABELS: Record<CourseTemplate["review_frequency"], string> = {
  first_publish_only: "First publish only",
  every_change: "Every change",
  never: "Never (publish straight away)"
};

export const TEMPLATE_FIELDS = Object.keys(TEMPLATE_SPEC) as TemplateField[];

export type TemplateParseResult =
  | { ok: true; values: Partial<CourseTemplate> }
  | { ok: false; errors: Partial<Record<TemplateField | "_", string>> };

/** Checks a partial template from the browser. Unknown fields and wrong types are refused. */
export function parseTemplateInput(input: Record<string, unknown>, current?: CourseTemplate): TemplateParseResult {
  const errors: Partial<Record<TemplateField | "_", string>> = {};
  const values: Partial<CourseTemplate> = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!(key in TEMPLATE_SPEC)) {
      errors._ = `Unknown field: ${key.slice(0, 40)}`;
      continue;
    }
    const field = key as TemplateField;
    const spec = TEMPLATE_SPEC[field];
    switch (spec.kind) {
      case "int": {
        if (typeof raw !== "number" || !Number.isInteger(raw) || raw < spec.min || raw > spec.max) {
          errors[field] = `Enter a whole number from ${spec.min} to ${spec.max}.`;
        } else (values as Record<string, unknown>)[field] = raw;
        break;
      }
      case "bool": {
        if (typeof raw !== "boolean") errors[field] = "Choose yes or no.";
        else (values as Record<string, unknown>)[field] = raw;
        break;
      }
      case "choice": {
        if (typeof raw !== "string" || !spec.options.includes(raw)) errors[field] = "Choose one of the options.";
        else (values as Record<string, unknown>)[field] = raw;
        break;
      }
      case "name": {
        const name = typeof raw === "string" ? raw.trim() : "";
        if (!name) errors.name = "Give the template a name.";
        else if (name.length > 150) errors.name = "Keep the name to 150 characters.";
        else values.name = name;
        break;
      }
      case "price": {
        if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 1_000_000) {
          errors.minimum_price = "Enter a price from 0 to 10,00,000.";
        } else if (Math.abs(Math.round(raw * 100) - raw * 100) > 1e-6) {
          errors.minimum_price = "Use at most two decimal places.";
        } else values.minimum_price = raw;
        break;
      }
      case "sections": {
        if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string")) {
          errors.default_sections = "Default sections must be a list of names.";
          break;
        }
        const sections = (raw as string[]).map((item) => item.trim()).filter(Boolean);
        if (sections.length > 20) errors.default_sections = "Up to 20 default sections.";
        else if (sections.some((item) => item.length > 80)) errors.default_sections = "Keep each section name to 80 characters.";
        else values.default_sections = sections;
        break;
      }
    }
  }

  // Cross-field rules, judged on the values after the change.
  const merged = { ...current, ...values } as Partial<CourseTemplate>;
  if (
    typeof merged.outcomes_min === "number" &&
    typeof merged.outcomes_max === "number" &&
    merged.outcomes_min > merged.outcomes_max &&
    !errors.outcomes_min &&
    !errors.outcomes_max
  ) {
    errors.outcomes_max = "\"To\" must be at least \"from\".";
  }
  if (
    typeof merged.required_lessons === "number" &&
    typeof merged.min_lessons === "number" &&
    merged.required_lessons > merged.min_lessons &&
    !errors.required_lessons &&
    !errors.min_lessons
  ) {
    errors.required_lessons = "Required lessons can't be more than minimum lessons.";
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}

/** A clean category or level name (same rule as the database), or an error sentence. */
export function cleanLmsName(raw: unknown, label: "category" | "level"): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!name) return { ok: false, error: `Give the ${label} a name.` };
  if (name.length > 60) return { ok: false, error: `Keep the ${label} name to 60 characters.` };
  return { ok: true, name };
}
