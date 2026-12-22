import { z } from "zod";
import { payrollRoute, json, periodWithRight } from "@/lib/payroll/api";
import { assertCan, logPayrollView, PayrollNotFoundError } from "@/lib/payroll/access";
import { removePayslip } from "@/lib/payroll/period";

/** Un bulletin complet (lignes, bases, taux, paramètres utilisés), consultation journalisée. */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const payslip = await ctx.db.payslip.findFirst({ where: { id } });
  if (!payslip) throw new PayrollNotFoundError("Bulletin introuvable.");
  const period = await periodWithRight(ctx.db, ctx, payslip.periodId, "view");
  await logPayrollView(ctx.scope, ctx.session.id, "Payslip", id);
  return json({ period: { id: period.id, month: period.month, status: period.status, paymentDate: period.paymentDate }, employer: period.employer, data: [payslip] });
});

/** Supprime le bulletin d'un salarié pour ce mois (paie en préparation ; motif exigé s'il a déjà été validé). */
export const DELETE = payrollRoute(async (req, ctx, { id }) => {
  const { reason } = z.object({ reason: z.string().max(1000).nullish() }).parse(await req.json().catch(() => ({})));
  const payslip = await ctx.db.payslip.findFirst({ where: { id }, select: { periodId: true, employeeId: true } });
  if (!payslip) throw new PayrollNotFoundError("Bulletin introuvable.");
  const period = await periodWithRight(ctx.db, ctx, payslip.periodId, "view");
  assertCan(ctx.access, period.employer.structure, "edit");
  await removePayslip(ctx.scope, period, payslip.employeeId, { id: ctx.session.id, name: ctx.session.name }, reason);
  return json({ ok: true });
});
