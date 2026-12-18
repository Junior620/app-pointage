import { payrollRoute, json, periodWithRight } from "@/lib/payroll/api";
import { logPayrollView, PayrollNotFoundError } from "@/lib/payroll/access";

/** Un bulletin complet (lignes, bases, taux, paramètres utilisés), consultation journalisée. */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const payslip = await ctx.db.payslip.findFirst({ where: { id } });
  if (!payslip) throw new PayrollNotFoundError("Bulletin introuvable.");
  const period = await periodWithRight(ctx.db, ctx, payslip.periodId, "view");
  await logPayrollView(ctx.scope, ctx.session.id, "Payslip", id);
  return json({ period: { id: period.id, month: period.month, status: period.status, paymentDate: period.paymentDate }, employer: period.employer, data: [payslip] });
});
