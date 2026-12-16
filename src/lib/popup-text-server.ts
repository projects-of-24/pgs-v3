import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PopupHttpError } from "@/lib/popups-server";
import { AUDIENCES, checkPopupText, fieldsOf, hiddenChoices, POPUP_TEXT, type Audience, type PopupWords } from "@/features/popups/popup-text";
import { logServerError } from "@/lib/server-security";
import type { PopupKey } from "@/features/popups/popup-open";
import { checkQuickCallText, QUICK_CALL, quickCallColumns, quickCallDefaults, quickCallParts, type QuickCallKey } from "@/features/popups/quick-call-text";

function specOf(key: PopupKey) {
  const spec = POPUP_TEXT[key];
  if (!spec) throw new PopupHttpError(404, "Popup not found.");
  return spec;
}

/** Word columns, then one show_<part> column per part that can be hidden: only the parts this popup has. */
function columnsOf(key: PopupKey): string[] {
  const spec = specOf(key);
  return [...fieldsOf(key).map(({ name }) => name), ...spec.parts.filter((part) => !part.fixed).map(({ name }) => `show_${name}`)];
}

function wordsOf(key: PopupKey, row: Record<string, unknown> | null): PopupWords {
  const spec = specOf(key);
  if (!row) return { text: { ...spec.defaults.text }, shown: { ...spec.defaults.shown } };
  return {
    text: Object.fromEntries(fieldsOf(key).map(({ name }) => [name, typeof row[name] === "string" ? (row[name] as string) : ""])),
    shown: Object.fromEntries(spec.parts.filter((part) => !part.fixed).map(({ name }) => [name, row[`show_${name}`] === true]))
  };
}

/** For the website: read on the server, so visitors never touch the tables. */
export async function loadPopupText(key: PopupKey, audience: Audience): Promise<PopupWords> {
  const { data, error } = await createSupabaseAdminClient()
    .from(AUDIENCES[audience].table)
    .select(columnsOf(key).join(","))
    .eq("popup", key)
    .maybeSingle();
  if (error) throw error;
  return wordsOf(key, data as Record<string, unknown> | null);
}

/** The dropdowns a Super Admin hid for this audience. If the words cannot be read, the popup asks everything, and so does the server. */
export async function loadHiddenChoices(key: PopupKey, audience: Audience): Promise<string[]> {
  try {
    return hiddenChoices(key, (await loadPopupText(key, audience)).shown);
  } catch (error) {
    logServerError("popup_text_read_failed", error, { popup: key, audience });
    return [];
  }
}

/** For Super Admin: the signed-in session, so the database checks the role as well. */
export async function loadPopupTextForAdmin(key: PopupKey, audience: Audience): Promise<PopupWords & { updatedAt: string | null }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from(AUDIENCES[audience].table)
    .select([...columnsOf(key), "updated_at"].join(","))
    .eq("popup", key)
    .maybeSingle();
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  return { ...wordsOf(key, row), updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null };
}

export async function savePopupText(key: PopupKey, audience: Audience, input: Record<string, unknown>) {
  const { text, shown, errors } = checkPopupText(key, input);
  if (Object.keys(errors).length) return { ok: false as const, errors };
  const row: Record<string, string | boolean | null> = {};
  for (const [name, value] of Object.entries(text)) row[name] = value || null;
  for (const [name, value] of Object.entries(shown)) row[`show_${name}`] = value;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from(AUDIENCES[audience].table).update(row).eq("popup", key).select("popup");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new PopupHttpError(403, "Only a Super Admin can edit popups.");
  return { ok: true as const, ...(await loadPopupTextForAdmin(key, audience)) };
}

// ── Quick Call and Scholarship Call (quick-call-text.ts): their own parts, in the same three tables ──

function quickCallWordsOf(audience: Audience, row: Record<string, unknown> | null, popup: QuickCallKey): PopupWords {
  const defaults = quickCallDefaults(audience, popup);
  if (!row) return defaults;
  const parts = quickCallParts(audience);
  return {
    text: Object.fromEntries(parts.flatMap((part) => part.fields).map(({ name }) => [name, typeof row[name] === "string" ? (row[name] as string) : ""])),
    shown: Object.fromEntries(parts.filter((part) => !part.fixed).map(({ name }) => [name, row[`show_${name}`] === true]))
  };
}

/** For the website (service role). */
export async function loadQuickCallText(audience: Audience, popup: QuickCallKey = QUICK_CALL): Promise<PopupWords> {
  const { data, error } = await createSupabaseAdminClient()
    .from(AUDIENCES[audience].table)
    .select(quickCallColumns(audience).join(","))
    .eq("popup", popup)
    .maybeSingle();
  if (error) throw error;
  return quickCallWordsOf(audience, data as Record<string, unknown> | null, popup);
}

/** For Super Admin: the signed-in session, so the database checks the role as well. */
export async function loadQuickCallTextForAdmin(audience: Audience, popup: QuickCallKey = QUICK_CALL): Promise<PopupWords & { updatedAt: string | null }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from(AUDIENCES[audience].table)
    .select([...quickCallColumns(audience), "updated_at"].join(","))
    .eq("popup", popup)
    .maybeSingle();
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  return { ...quickCallWordsOf(audience, row, popup), updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null };
}

export async function saveQuickCallText(audience: Audience, input: Record<string, unknown>, popup: QuickCallKey = QUICK_CALL) {
  const { text, shown, errors } = checkQuickCallText(audience, input);
  if (Object.keys(errors).length) return { ok: false as const, errors };
  const row: Record<string, string | boolean | null> = {};
  for (const [name, value] of Object.entries(text)) row[name] = value || null;
  for (const [name, value] of Object.entries(shown)) row[`show_${name}`] = value;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from(AUDIENCES[audience].table).update(row).eq("popup", popup).select("popup");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new PopupHttpError(403, "Only a Super Admin can edit popups.");
  return { ok: true as const, ...(await loadQuickCallTextForAdmin(audience, popup)) };
}
