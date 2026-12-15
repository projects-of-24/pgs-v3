/**
 * The popup words tables are written from popup-text.ts, so the database always has the master parts.
 * After changing the parts, limits or Figma words, rewrite the migration (before it is deployed):
 *   WRITE_POPUP_MIGRATION=1 npx vitest run src/features/popups/popup-text-migration.test.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUDIENCE_KEYS, AUDIENCES, hideableParts, POPUP_TEXT, wordColumns, type Audience } from "./popup-text";
import type { PopupKey } from "./popup-open";

const FILE = "supabase/migrations/20261228130000_popup_content.sql";

/** The answer columns a hidden dropdown leaves empty. Switch answers are an empty list instead. */
const ANSWERS: Record<string, string[]> = {
  join_team_leads: ["referral_interest"],
  loan_leads: ["country"],
  apply_pgs_leads: ["planning_to_study"],
  scholarship_leads: ["country", "course_level"],
  medical_finance_leads: ["prep_stage"],
  financial_leads: ["study_stage"],
  rotation_enquiry_leads: ["describes_best"],
  rotation_document_leads: ["describes_best"]
};

function literal(value: string | null): string {
  if (value === null || value === "") return "null";
  const quoted = value.replace(/'/g, "''");
  return /[\n\\]/.test(value) ? `E'${quoted.replace(/\\/g, "\\\\").replace(/\n/g, "\\n")}'` : `'${quoted}'`;
}

const KEYS = Object.keys(POPUP_TEXT) as PopupKey[];

/**
 * A popup's row: its Figma words; parts it does not have stay empty and hidden.
 * Premium starts with the left side (purple) shown and only the send button on the form side; the rest is
 * hidden (owner, 2026-12-14: its words come later).
 */
function rowValues(key: PopupKey, audience: Audience): string[] {
  const spec = POPUP_TEXT[key];
  const has = new Set(spec.parts.filter((part) => audience !== "premium" || part.group === "left").map((part) => part.name));
  return [
    `'${key}'`,
    ...wordColumns().map((column) => literal(spec.defaults.text[column.name] ?? "")),
    ...hideableParts().map((part) => String(has.has(part.name) && spec.defaults.shown[part.name] === true))
  ];
}

function tableSql(audience: Audience): string {
  const { table, label } = AUDIENCES[audience];
  const columns = [
    `  popup text primary key check (popup in (${KEYS.map((key) => `'${key}'`).join(", ")}))`,
    ...wordColumns().map((column) => {
      const link = column.kind === "link" ? " check (" + column.name + " ~ '^(/[^/\\\\[:space:]][^[:space:]]*|/|https://[^[:space:]]+)$')" : "";
      return `  ${column.name} varchar(${column.size})${column.fixed ? " not null" : ""}${link}`;
    }),
    ...hideableParts().map((part) => `  show_${part.name} boolean not null default false`),
    `  constraint ${table}_shown_have_words check (\n    ${hideableParts()
      .map((part) => `(not show_${part.name} or (${part.fields.map((field) => `coalesce(${field}, '') <> ''`).join(" and ")}))`)
      .join("\n    and ")}\n  )`,
    "  updated_at timestamptz not null default now()",
    "  updated_by uuid references auth.users (id) on delete set null"
  ];
  const names = ["popup", ...wordColumns().map(({ name }) => name), ...hideableParts().map((part) => `show_${part.name}`)];
  return [
    `-- ${label}: ${AUDIENCES[audience].help}`,
    `create table public.${table} (\n${columns.join(",\n")}\n);`,
    `comment on table public.${table} is 'Popup words for ${label.toLowerCase()} visitors, one row per popup. Edited at /ops/popups/<popup>?audience=${audience}.';`,
    `insert into public.${table} (\n  ${names.join(", ")}\n) values\n${KEYS.map((key) => `  (${rowValues(key, audience).join(", ")})`).join(",\n")};`,
    `create trigger ${table}_touch before update on public.${table}\n  for each row execute function private.popup_content_touch();`,
    `alter table public.${table} enable row level security;`,
    `revoke all on public.${table} from public, anon, authenticated;`,
    `grant select, update on public.${table} to authenticated;`,
    `grant select on public.${table} to service_role;`,
    `create policy "super admins read popup content" on public.${table}\n  for select to authenticated using (private.lms_is_super_admin());`,
    `create policy "super admins change popup content" on public.${table}\n  for update to authenticated using (private.lms_is_super_admin()) with check (private.lms_is_super_admin());`
  ].join("\n");
}

export function migrationSql(): string {
  return [
    "-- The words of every website popup, edited by a Super Admin at /ops/popups/<popup> (Figma master 21:1285).",
    "-- WRITTEN BY src/features/popups/popup-text-migration.test.ts FROM popup-text.ts: change that file, not this one.",
    "-- Three tables, one per audience (not logged in, logged in / Standard, Premium), one row per popup.",
    "-- Every row has the same master parts; a popup leaves the parts it does not have empty and hidden.",
    "-- Each part can be hidden (show_<part>); a shown part has its words. The send button is always shown.",
    "-- All three start with the same Figma words; Premium shows the left side and only the send button on the form.",
    "-- The website reads them on the server (service role);",
    "-- only a Super Admin reads or changes them directly.",
    "",
    "-- Who saved last, and when. The popup of a row never changes.",
    "create or replace function private.popup_content_touch()\nreturns trigger\nlanguage plpgsql\nset search_path = ''\nas $$\nbegin\n  new.popup := old.popup;\n  new.updated_at := now();\n  new.updated_by := auth.uid();\n  return new;\nend;\n$$;",
    "revoke all on function private.popup_content_touch() from public, anon, authenticated;",
    "",
    ...AUDIENCE_KEYS.flatMap((audience) => [tableSql(audience), ""]),
    "-- A hidden dropdown is not asked, so a lead can come without its answer.",
    ...Object.entries(ANSWERS).flatMap(([table, columns]) => columns.map((column) => `alter table public.${table} alter column ${column} drop not null;`)),
    "-- A logged-in student is not asked for a phone; an account without one sends a Join the team lead without it.",
    "alter table public.join_team_leads alter column phone drop not null;",
    ""
  ].join("\n");
}

describe("popup words migration", () => {
  it("matches popup-text.ts", () => {
    if (process.env.WRITE_POPUP_MIGRATION === "1") writeFileSync(FILE, migrationSql());
    expect(readFileSync(FILE, "utf8").replace(/\r\n/g, "\n")).toBe(migrationSql());
  });
});
