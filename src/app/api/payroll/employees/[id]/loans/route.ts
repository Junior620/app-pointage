import { payrollRoute, json, employeeWithRight } from "@/lib/payroll/api";
import { loanSchema } from "@/lib/payroll/schemas";
import { createAuditLog } from "@/lib/audit";

/** Prêt ou avance remboursable : la mensualité est retenue automatiquement à chaque calcul de paie. */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  await employeeWithRight(ctx.db, ctx, id, "edit");
  const input = loanSchema.parse(await req.json());
  const loan = await ctx.db.payrollLoan.create({
    data: {
      organizationId: ctx.org.id,
      employeeId: id,
      label: input.label,
      principal: input.principal,
      monthlyInstallment: input.monthlyInstallment,
      startMonth: input.startMonth,
      grantedAt: new Date(`${input.grantedAt}T00:00:00.000Z`),
      note: input.note || null,
    },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "CREATE", entity: "PayrollLoan", entityId: loan.id, after: loan });
  return json({ data: loan }, 201);
});
