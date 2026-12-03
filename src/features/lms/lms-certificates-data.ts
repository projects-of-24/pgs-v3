import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsDatabaseError } from "@/features/lms/lms-server";
import type { LmsCertificateTemplate, LmsCompletionRules, LmsSignatureStatus } from "@/features/lms/lms-certificates";

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw lmsDatabaseError(error);
  return data as T;
}

export const LMS_SIGNATURE_BUCKET = "lms-signatures";

/**
 * Short-lived links for signature images. Call only with paths a database function has just
 * returned for this person (the functions check the menu tick and whose signature it is).
 */
export async function signatureUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  if (!wanted.length) return urls;
  const { data } = await createSupabaseAdminClient().storage.from(LMS_SIGNATURE_BUCKET).createSignedUrls(wanted, 300);
  for (const item of data ?? []) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  return urls;
}

export type LmsCompletionSettings = {
  rules: LmsCompletionRules & { saved: boolean; updated_at: string };
  template: LmsCertificateTemplate & { saved: boolean; updated_at: string };
};

export const loadLmsCompletion = () => rpc<LmsCompletionSettings>("lms_admin_completion_get");

export type LmsSignatureOverview = {
  name: string;
  enabled: boolean;
  prefix: string;
  latest: { id: string; status: LmsSignatureStatus; reason: string | null; path: string; created_at: string; reviewed_at: string | null } | null;
  in_use: { id: string; path: string; reviewed_at: string | null } | null;
  template: LmsCertificateTemplate & { saved: boolean };
  issued: number;
  courses: number;
};

export const loadMySignatureOverview = () => rpc<LmsSignatureOverview>("lms_teach_signature_overview");

export type LmsSignatureHistoryRow = {
  id: string;
  status: LmsSignatureStatus;
  reason: string | null;
  storage_path: string;
  created_at: string;
  reviewed_at: string | null;
  in_use: boolean;
};

export async function loadMySignatureHistory(): Promise<LmsSignatureHistoryRow[]> {
  return (await rpc<LmsSignatureHistoryRow[] | null>("lms_teach_signature_history")) ?? [];
}

export type LmsSignatureRow = {
  id: string;
  creator_id: string;
  creator_name: string;
  creator_email: string | null;
  status: LmsSignatureStatus;
  reason: string | null;
  storage_path: string;
  created_at: string;
  reviewed_at: string | null;
  reviewer_name: string | null;
  in_use: boolean;
};

export async function listLmsSignatures(status: "pending" | "approved" | "rejected"): Promise<LmsSignatureRow[]> {
  return (await rpc<LmsSignatureRow[] | null>("lms_admin_signature_list", { p_status: status })) ?? [];
}

export const loadLmsSignatureCounts = () => rpc<{ pending: number; approved: number; rejected: number }>("lms_admin_signature_counts");
