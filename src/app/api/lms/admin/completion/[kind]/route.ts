import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError } from "@/features/lms/lms-server";
import { callRpc, readBody } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ kind: string }> };

const RULE_KEYS = ["progress_counts", "complete_at", "certificate_enabled", "certificate_prefix", "access_length", "access_months"];
const TEMPLATE_KEYS = ["title", "subtitle", "name_line", "course_line", "signature_role"];

/**
 * PUT /api/lms/admin/completion/rules    { progress_counts, complete_at, ... } → { changed }
 * PUT /api/lms/admin/completion/template { title, subtitle, ... }              → { changed }
 */
export async function PUT(request: Request, { params }: Context) {
  const { kind } = await params;
  return adminAction("lms-admin-completion", async (supabase) => {
    const keys = kind === "rules" ? RULE_KEYS : kind === "template" ? TEMPLATE_KEYS : null;
    if (!keys) throw new LmsHttpError(404, "Not found.");
    const input = await readBody(request, 4_000);
    const values = Object.fromEntries(keys.filter((key) => key in input).map((key) => [key, input[key]]));
    const changed = await callRpc<string[]>(supabase, kind === "rules" ? "lms_admin_completion_save" : "lms_admin_certificate_template_save", {
      p_values: values
    });
    return { changed: changed ?? [] };
  });
}
