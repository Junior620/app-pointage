import { NextResponse } from "next/server";
import { payrollRoute, employeeWithRight } from "@/lib/payroll/api";
import { logPayrollView, PayrollNotFoundError } from "@/lib/payroll/access";
import { payrollStorage } from "@/lib/payroll/storage";

/** Ouvre une pièce jointe (lien signé d'une heure, consultation journalisée). */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const doc = await ctx.db.payrollDocument.findFirst({ where: { id } });
  if (!doc) throw new PayrollNotFoundError("Document introuvable.");
  await employeeWithRight(ctx.db, ctx, doc.employeeId, "view");
  const storage = await payrollStorage();
  const { data, error } = await storage.createSignedUrl(doc.path, 3600);
  if (error || !data?.signedUrl) throw new PayrollNotFoundError("Fichier introuvable dans le stockage.");
  await logPayrollView(ctx.scope, ctx.session.id, "PayrollDocument", doc.id);
  return NextResponse.redirect(data.signedUrl);
});
