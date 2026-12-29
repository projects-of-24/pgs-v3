import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CARD_ACCENTS, type CardAccent } from "./rules";

/**
 * B2 Loopboard card templates (server only).
 * Reads and writes go through the signed-in staff member's Supabase client, so RLS decides:
 * staff who manage students read live templates; only loopboard.templates.manage (super admin) writes.
 */

export type TemplateCard = {
  id: string;
  title: string;
  details: string;
  accent: CardAccent;
  needsDocument: boolean;
  checklist: string[];
};

export type Template = { id: string; name: string; description: string; archived: boolean; cards: TemplateCard[] };

/** What the mentor's "Apply template" picker needs. */
export type TemplateOption = { id: string; name: string; cardCount: number };

type TemplateRow = { id: string; name: string; description: string; archived_at: string | null; created_at: string };
type CardRow = {
  id: string; template_id: string; title: string; details: string; accent: string;
  needs_document: boolean; checklist: string[] | null; sort_order: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const accentOf = (v: unknown): CardAccent => ((CARD_ACCENTS as readonly string[]).includes(String(v)) ? (String(v) as CardAccent) : "none");

export async function listTemplates(client: SupabaseClient): Promise<Template[]> {
  const [tpls, cards] = await Promise.all([
    client.from("loopboard_templates").select("id,name,description,archived_at,created_at").order("archived_at", { nullsFirst: true }).order("name"),
    client.from("loopboard_template_cards").select("id,template_id,title,details,accent,needs_document,checklist,sort_order").order("sort_order").order("created_at")
  ]);
  const cardRows = (cards.data ?? []) as CardRow[];
  return ((tpls.data ?? []) as TemplateRow[]).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    archived: Boolean(t.archived_at),
    cards: cardRows
      .filter((c) => c.template_id === t.id)
      .map((c) => ({ id: c.id, title: c.title, details: c.details, accent: accentOf(c.accent), needsDocument: c.needs_document, checklist: c.checklist ?? [] }))
  }));
}

export async function listTemplateOptions(client: SupabaseClient): Promise<TemplateOption[]> {
  return (await listTemplates(client)).filter((t) => !t.archived && t.cards.length).map((t) => ({ id: t.id, name: t.name, cardCount: t.cards.length }));
}

function text(value: unknown, max: number, field: string, required = true): string {
  const v = typeof value === "string" ? value.trim() : "";
  if ((required && !v) || v.length > max) throw new Error(`${field} is ${v ? "too long" : "required"}.`);
  return v;
}

function checklistOf(value: unknown): string[] {
  const lines = (typeof value === "string" ? value.split("\n") : Array.isArray(value) ? value.map(String) : [])
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 30) throw new Error("A card holds at most 30 checklist items.");
  if (lines.some((l) => l.length > 255)) throw new Error("A checklist item is too long.");
  return lines;
}

function fail(error: { message?: string } | null, fallback: string): never {
  const m = error?.message ?? "";
  if (m.includes("loopboard_template_full")) throw new Error("A template holds at most 40 cards.");
  if (m.includes("loopboard_templates_name_live_uidx") || m.includes("duplicate key")) throw new Error("A template with that name already exists.");
  throw new Error(fallback);
}

/** Template manager actions. Caller must already hold loopboard.templates.manage (RLS checks again). */
export async function runTemplateAction(client: SupabaseClient, userId: string, input: Record<string, unknown>): Promise<void> {
  const action = input.action;
  if (action === "create") {
    const { error } = await client.from("loopboard_templates").insert({
      name: text(input.name, 120, "Name"), description: text(input.description, 500, "Description", false), created_by: userId, updated_by: userId
    });
    if (error) fail(error, "Unable to create the template.");
    return;
  }
  if (!isUuid(input.templateId)) throw new Error("Template not found.");
  const templateId = input.templateId;
  const touch = async () => {
    await client.from("loopboard_templates").update({ updated_by: userId, updated_at: new Date().toISOString() }).eq("id", templateId);
  };
  if (action === "rename") {
    const { data, error } = await client.from("loopboard_templates")
      .update({ name: text(input.name, 120, "Name"), description: text(input.description, 500, "Description", false), updated_by: userId, updated_at: new Date().toISOString() })
      .eq("id", templateId).select("id");
    if (error || !data?.length) fail(error, "Unable to save the template.");
    return;
  }
  if (action === "archive" || action === "restore") {
    const { data, error } = await client.from("loopboard_templates")
      .update({ archived_at: action === "archive" ? new Date().toISOString() : null, updated_by: userId, updated_at: new Date().toISOString() })
      .eq("id", templateId).select("id");
    if (error || !data?.length) fail(error, "Unable to update the template.");
    return;
  }
  if (action === "card-add" || action === "card-save") {
    const row = {
      title: text(input.title, 255, "Card title"),
      details: text(input.details, 6000, "Details", false),
      accent: accentOf(input.accent),
      needs_document: input.needsDocument === true,
      checklist: checklistOf(input.checklist)
    };
    if (action === "card-add") {
      const { data: last } = await client.from("loopboard_template_cards").select("sort_order").eq("template_id", templateId).order("sort_order", { ascending: false }).limit(1);
      const sort = (((last ?? []) as Array<{ sort_order: number }>)[0]?.sort_order ?? 0) + 1;
      const { error } = await client.from("loopboard_template_cards").insert({ ...row, template_id: templateId, sort_order: sort });
      if (error) fail(error, "Unable to add the card.");
    } else {
      if (!isUuid(input.cardId)) throw new Error("Card not found.");
      const { data, error } = await client.from("loopboard_template_cards").update(row).eq("id", input.cardId).eq("template_id", templateId).select("id");
      if (error || !data?.length) fail(error, "Unable to save the card.");
    }
    await touch();
    return;
  }
  if (action === "card-remove") {
    if (!isUuid(input.cardId)) throw new Error("Card not found.");
    const { data, error } = await client.from("loopboard_template_cards").delete().eq("id", input.cardId).eq("template_id", templateId).select("id");
    if (error || !data?.length) fail(error, "Card not found.");
    await touch();
    return;
  }
  if (action === "card-move") {
    if (!isUuid(input.cardId) || (input.direction !== "up" && input.direction !== "down")) throw new Error("Card not found.");
    const { data } = await client.from("loopboard_template_cards").select("id,sort_order").eq("template_id", templateId).order("sort_order").order("created_at");
    const list = (data ?? []) as Array<{ id: string; sort_order: number }>;
    const i = list.findIndex((c) => c.id === input.cardId);
    const j = input.direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    for (const [n, c] of list.entries()) {
      await client.from("loopboard_template_cards").update({ sort_order: n + 1 }).eq("id", c.id).eq("template_id", templateId);
    }
    await touch();
    return;
  }
  throw new Error("Unknown action.");
}
