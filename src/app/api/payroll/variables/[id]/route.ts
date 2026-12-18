import { payrollRoute, json, periodWithRight } from "@/lib/payroll/api";
import { PayrollNotFoundError, PayrollRuleError } from "@/lib/payroll/access";
import { createAuditLog } from "@/lib/audit";

export const DELETE = payrollRoute(async (_req, ctx, { id }) => {
  const variable = await ctx.db.payrollVariable.findFirst({ where: { id } });
  if (!variable) throw new PayrollNotFoundError();
  const period = await periodWithRight(ctx.db, ctx, variable.periodId, "edit");
  if (period.status !== "PREPARATION") throw new PayrollRuleError("La paie n'est plus en préparation.");
  if (variable.source !== "MANUAL") throw new PayrollRuleError("Élément calculé (heures sup, prêt) : modifiez les présences ou le prêt, puis recalculez.");
  await ctx.db.payrollVariable.delete({ where: { id } });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "DELETE", entity: "PayrollVariable", entityId: id, before: variable });
  return json({ ok: true });
});
