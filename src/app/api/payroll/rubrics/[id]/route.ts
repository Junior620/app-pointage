import { payrollRoute, json } from "@/lib/payroll/api";
import { PayrollAccessError, PayrollNotFoundError, PayrollRuleError } from "@/lib/payroll/access";
import { canAny } from "@/lib/payroll/rights";
import { createAuditLog } from "@/lib/audit";
import { rubricData, rubricSchema } from "@/lib/payroll/schemas";

/** Modifier une rubrique : les bulletins déjà calculés gardent leurs lignes (calcul figé). */
export const PATCH = payrollRoute(async (req, ctx, { id }) => {
  if (!canAny(ctx.access, "settings")) throw new PayrollAccessError();
  const before = await ctx.db.payrollRubric.findFirst({ where: { id } });
  if (!before) throw new PayrollNotFoundError();
  const input = rubricSchema.parse(await req.json());
  if (before.system && (input.code !== before.code || input.kind !== before.kind || input.calcMode !== before.calcMode || input.active === false)) {
    throw new PayrollRuleError("Rubrique utilisée par le moteur : seuls le libellé, le traitement fiscal et social, le taux et le compte se modifient.");
  }
  if (input.code !== before.code && (await ctx.db.payrollRubric.findFirst({ where: { code: input.code } }))) throw new PayrollRuleError("Ce code de rubrique existe déjà.");
  const updated = await ctx.db.payrollRubric.update({ where: { id }, data: rubricData(input) });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollRubric", entityId: id, before, after: updated });
  return json({ data: updated });
});
