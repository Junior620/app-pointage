import type { Prisma } from "@prisma/client";
import { payrollRoute, json, employeeWithRight } from "@/lib/payroll/api";
import { PayrollNotFoundError } from "@/lib/payroll/access";
import { itemSchema, toDbFields } from "@/lib/payroll/schemas";
import { createAuditLog } from "@/lib/audit";

/** Élément fixe de rémunération (prime, indemnité, retenue récurrente), daté. */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  await employeeWithRight(ctx.db, ctx, id, "edit");
  const input = itemSchema.parse(await req.json());
  const rubric = await ctx.db.payrollRubric.findFirst({ where: { id: input.rubricId, active: true } });
  if (!rubric) throw new PayrollNotFoundError("Rubrique introuvable.");
  const item = await ctx.db.payrollEmployeeItem.create({
    data: { ...(toDbFields(input) as Prisma.PayrollEmployeeItemUncheckedCreateInput), organizationId: ctx.org.id, employeeId: id },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "CREATE", entity: "PayrollEmployeeItem", entityId: item.id, after: { ...item, rubric: rubric.code } });
  return json({ data: item }, 201);
});
