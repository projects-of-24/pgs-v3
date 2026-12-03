import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LmsHttpError } from "@/features/lms/lms-server";
import { TEMPLATE_FIELDS, type CourseTemplate } from "@/features/lms/lms-template";

export type LmsCategory = { id: string; name: string; position: number; is_hidden: boolean };
export type LmsLevel = { id: string; name: string; description: string | null; position: number };

/** Reads go through RLS (any LMS menu may read setup lists); callers check the page's menu first. */
export async function listLmsCategories(): Promise<LmsCategory[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("lms_categories")
    .select("id,name,position,is_hidden")
    .eq("is_deleted", false)
    .order("position", { ascending: true });
  if (error) throw new LmsHttpError(400, "Unable to load categories.");
  return (data ?? []) as LmsCategory[];
}

export async function listLmsLevels(): Promise<LmsLevel[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("lms_levels")
    .select("id,name,description,position")
    .eq("is_deleted", false)
    .order("position", { ascending: true });
  if (error) throw new LmsHttpError(400, "Unable to load levels.");
  return (data ?? []) as LmsLevel[];
}

export type LmsCourseTemplateRow = CourseTemplate & { updated_at: string };

export async function loadLmsCourseTemplate(): Promise<LmsCourseTemplateRow> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("lms_course_template")
    .select([...TEMPLATE_FIELDS, "updated_at"].join(","))
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) throw new LmsHttpError(404, "There is no course template yet.");
  const row = data as unknown as Record<string, unknown>;
  return { ...(row as unknown as LmsCourseTemplateRow), minimum_price: Number(row.minimum_price) };
}

/** Level description: optional text up to 300 characters. */
export function cleanLevelDescription(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw new LmsHttpError(422, "Description must be text.", { description: "Description must be text." });
  const text = raw.trim();
  if (text.length > 300) {
    throw new LmsHttpError(422, "Keep the description to 300 characters.", { description: "Keep the description to 300 characters." });
  }
  return text || null;
}
