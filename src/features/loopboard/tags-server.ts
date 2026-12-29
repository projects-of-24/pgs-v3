import type { SupabaseClient } from "@supabase/supabase-js";
import { logServerError } from "@/lib/server-security";
import { MAX_PLAN_LENGTH, SNIPPET_KINDS, TAG_COLORS, type SnippetKind, type Tag, type TagColor } from "./rules";

/**
 * B5: the shared Loopboard tag list. Everyone signed in reads it; only loopboard.tags.manage
 * (admins and super admins) saves it, through loopboard_save_tags, which checks the permission,
 * the limits (name 1-24 characters, unique; 6 colours; 16 active) and writes the audit row.
 * Tags are never deleted: archiving keeps them on the cards that have them.
 */
export const MAX_ACTIVE_TAGS = 16;
export const MAX_TAG_NAME = 24;

export async function listAllTags(client: SupabaseClient): Promise<Tag[]> {
  const { data, error } = await client.from("loopboard_tags").select("id,name,color,active").order("sort_order").order("name");
  if (error) logServerError("loopboard.tags.list", error);
  return ((data ?? []) as Array<{ id: string; name: string; color: string; active: boolean }>)
    .filter((t) => (TAG_COLORS as readonly string[]).includes(t.color))
    .map((t) => ({ id: t.id, name: t.name, color: t.color as TagColor, active: t.active }));
}

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Checks the list the page sends, then saves it in one go. Throws an Error with words for the page. */
export async function saveTags(client: SupabaseClient, input: Record<string, unknown>): Promise<void> {
  if (!Array.isArray(input.tags) || input.tags.length > 60) throw new Error("Send the tag list.");
  const rows = input.tags.map((raw) => {
    const t = (raw ?? {}) as Record<string, unknown>;
    const name = typeof t.name === "string" ? t.name.trim() : "";
    if (!name || name.length > MAX_TAG_NAME) throw new Error(`Each tag needs a name of 1 to ${MAX_TAG_NAME} characters.`);
    if (typeof t.color !== "string" || !(TAG_COLORS as readonly string[]).includes(t.color)) throw new Error("Pick a colour from the list.");
    return { id: isUuid(t.id) ? t.id : null, name, color: t.color, active: t.active !== false };
  });
  const names = rows.map((r) => r.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new Error("Two tags have the same name.");
  if (rows.filter((r) => r.active).length > MAX_ACTIVE_TAGS) throw new Error(`At most ${MAX_ACTIVE_TAGS} tags can be active. Archive one first.`);

  const { error } = await client.rpc("loopboard_save_tags", { tag_rows: rows });
  if (!error) return;
  const m = error.message ?? "";
  if (m.includes("loopboard_tag_duplicate")) throw new Error("A tag with that name already exists (archived tags count too).");
  if (m.includes("loopboard_too_many_tags")) throw new Error(`At most ${MAX_ACTIVE_TAGS} tags can be active. Archive one first.`);
  if (m.includes("loopboard_tag_invalid")) throw new Error(`Each tag needs a name of 1 to ${MAX_TAG_NAME} characters and a colour from the list.`);
  if (m.includes("loopboard_tags_forbidden")) throw new Error("Only admins and super admins can change tags.");
  logServerError("loopboard.tags.save", error);
  throw new Error("Unable to save the tags.");
}

/** B6: the three quick-reply lists. Admins read all of them on the settings page. */
export const MAX_SNIPPETS = 12;
export const MAX_SNIPPET_LENGTH = 160;

export async function listQuickReplies(client: SupabaseClient): Promise<Record<SnippetKind, string[]>> {
  const { data, error } = await client.from("loopboard_snippets").select("kind,body,sort_order").order("sort_order");
  if (error) logServerError("loopboard.snippets.list", error);
  const rows = (data ?? []) as Array<{ kind: string; body: string }>;
  return Object.fromEntries(SNIPPET_KINDS.map((k) => [k, rows.filter((r) => r.kind === k).map((r) => r.body)])) as Record<SnippetKind, string[]>;
}

/** Replaces one list. Throws an Error with words for the page. */
export async function saveQuickReplies(client: SupabaseClient, input: Record<string, unknown>): Promise<void> {
  const kind = input.kind;
  if (typeof kind !== "string" || !(SNIPPET_KINDS as readonly string[]).includes(kind)) throw new Error("Unknown list.");
  if (!Array.isArray(input.lines)) throw new Error("Send the lines.");
  const lines = input.lines.map((l) => (typeof l === "string" ? l.replace(/\s+/g, " ").trim() : "")).filter(Boolean);
  if (lines.length > MAX_SNIPPETS) throw new Error(`A list holds at most ${MAX_SNIPPETS} lines.`);
  const maxLength = kind.startsWith("plan_") ? MAX_PLAN_LENGTH : MAX_SNIPPET_LENGTH;
  if (lines.some((l) => l.length > maxLength)) throw new Error(`Each line can be at most ${maxLength} characters.`);
  const { error } = await client.rpc("loopboard_save_snippets", { snippet_kind: kind, bodies: lines });
  if (!error) return;
  const m = error.message ?? "";
  if (m.includes("loopboard_tags_forbidden")) throw new Error("Only admins and super admins can change quick replies.");
  if (m.includes("loopboard_snippet_invalid")) throw new Error(`Up to ${MAX_SNIPPETS} lines, each ${maxLength} characters or fewer.`);
  logServerError("loopboard.snippets.save", error);
  throw new Error("Unable to save the quick replies.");
}
