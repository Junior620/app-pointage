import { payrollRoute, json, periodWithRight } from "@/lib/payroll/api";
import { logPayrollView } from "@/lib/payroll/access";
import { latestPerEmployee } from "@/lib/payroll/payslips";

/** Bulletins complets d'un mois (édition PDF en série), consultation journalisée. */
export const GET = payrollRoute(async (req, ctx) => {
  const periodId = req.nextUrl.searchParams.get("periodId") ?? "";
  const ids = req.nextUrl.searchParams.get("ids")?.split(",").filter(Boolean);
  const period = await periodWithRight(ctx.db, ctx, periodId, "view");
  const rows = await ctx.db.payslip.findMany({ where: { periodId, ...(ids?.length ? { id: { in: ids } } : {}) }, orderBy: [{ employee: { lastName: "asc" } }] });
  const data = ids?.length ? rows : latestPerEmployee(rows);
  await logPayrollView(ctx.scope, ctx.session.id, "PayrollPeriod", periodId, { payslips: data.length });
  return json({ period: { id: period.id, month: period.month, status: period.status, paymentDate: period.paymentDate }, employer: period.employer, data });
});
