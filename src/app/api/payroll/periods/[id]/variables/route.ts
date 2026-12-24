import { z } from "zod";
import { payrollRoute, json, periodWithRight, employeeWithRight } from "@/lib/payroll/api";
import { assertCan, PayrollNotFoundError, PayrollRuleError } from "@/lib/payroll/access";
import { createAuditLog } from "@/lib/audit";

const schema = z.object({
  employeeId: z.string().min(1, "Choisissez un salarié"),
  rubricId: z.string().min(1, "Choisissez une rubrique"),
  amount: z.coerce.number().int().nullish(),
  rate: z.coerce.number().min(0, "Taux négatif").max(100, "Un taux ne peut pas dépasser 100 %").nullish(),
  quantity: z.coerce.number().nullish(),
  note: z.string().max(300).nullish(),
});

/** Élément variable du mois (prime, avance, retenue, heures…), saisi par la gestionnaire. */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  const period = await periodWithRight(ctx.db, ctx, id, "edit");
  if (period.status !== "PREPARATION") throw new PayrollRuleError("La paie n'est plus en préparation : renvoyez-la en préparation pour la modifier.");
  const input = schema.parse(await req.json());
  const employee = await employeeWithRight(ctx.db, ctx, input.employeeId, "edit");
  if (employee.structure !== period.employer.structure) throw new PayrollRuleError("Ce salarié ne relève pas de cet employeur.");
  const rubric = await ctx.db.payrollRubric.findFirst({ where: { id: input.rubricId, active: true } });
  if (!rubric) throw new PayrollNotFoundError("Rubrique introuvable.");
  if (input.amount == null && input.rate == null && input.quantity == null) throw new PayrollRuleError("Indiquez un montant, un taux ou un nombre d'heures.");
  assertCan(ctx.access, employee.structure, "edit");
  const variable = await ctx.db.payrollVariable.create({
    data: {
      organizationId: ctx.org.id,
      periodId: id,
      employeeId: input.employeeId,
      rubricId: rubric.id,
      amount: input.amount ?? null,
      rate: input.rate ?? null,
      quantity: input.quantity ?? null,
      note: input.note?.trim() || null,
      createdById: ctx.session.id,
    },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "CREATE", entity: "PayrollVariable", entityId: variable.id, after: { ...variable, rubric: rubric.code } });
  return json({ data: variable }, 201);
});
