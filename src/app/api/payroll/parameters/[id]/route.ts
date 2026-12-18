import { payrollRoute, json } from "@/lib/payroll/api";
import { PayrollAccessError, PayrollNotFoundError } from "@/lib/payroll/access";
import { canAny } from "@/lib/payroll/rights";
import { createAuditLog } from "@/lib/audit";

/** Confirmation d'un paramètre par la DAF (ou l'administrateur fonctionnel) : retire la mention « à valider ». */
export const PATCH = payrollRoute(async (_req, ctx, { id }) => {
  if (!canAny(ctx.access, "verifyDaf") && !canAny(ctx.access, "settings")) throw new PayrollAccessError("Seuls la DAF et l'administrateur fonctionnel valident les paramètres.");
  const row = await ctx.db.payrollParameter.findFirst({ where: { id } });
  if (!row) throw new PayrollNotFoundError();
  const updated = await ctx.db.payrollParameter.update({ where: { id }, data: { validated: true, validatedById: ctx.session.id, validatedAt: new Date() } });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "PAYROLL_PARAM_VALIDATE", entity: "PayrollParameter", entityId: id, before: { validated: row.validated }, after: { validated: true } });
  return json({ data: updated });
});
