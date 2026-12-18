import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Stockage privé des pièces du dossier salarié (contrats, avenants, justificatifs). */
export const PAYROLL_BUCKET = "payroll";
export const PAYROLL_MAX_BYTES = 10 * 1024 * 1024;
export const PAYROLL_ALLOWED: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

export async function payrollStorage() {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase.storage.getBucket(PAYROLL_BUCKET);
  if (!data) await supabase.storage.createBucket(PAYROLL_BUCKET, { public: false, fileSizeLimit: PAYROLL_MAX_BYTES });
  return supabase.storage.from(PAYROLL_BUCKET);
}
