import { z } from "zod";
import { payrollRoute, json, employeeWithRight } from "@/lib/payroll/api";
import { PayrollNotFoundError } from "@/lib/payroll/access";
import { createAuditLog } from "@/lib/audit";

/** Suspendre ou reprendre les retenues d'un prêt. */
export const PATCH = payrollRoute(async (req, ctx, { id }) => {
  const loan = await ctx.db.payrollLoan.findFirst({ where: { id } });
  if (!loan) throw new PayrollNotFoundError();
  await employeeWithRight(ctx.db, ctx, loan.employeeId, "edit");
  const { active } = z.object({ active: z.boolean() }).parse(await req.json());
  const updated = await ctx.db.payrollLoan.update({ where: { id }, data: { active } });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollLoan", entityId: id, before: loan, after: updated });
  return json({ data: updated });
});
