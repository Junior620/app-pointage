import { z } from "zod";
import { payrollRoute, json, periodWithRight } from "@/lib/payroll/api";
import { logPayrollView, PayrollNotFoundError } from "@/lib/payroll/access";
import { amendPayslip, removePayslip } from "@/lib/payroll/period";

/** Un bulletin complet (lignes, bases, taux, paramètres utilisés), consultation journalisée. */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const payslip = await ctx.db.payslip.findFirst({ where: { id } });
  if (!payslip) throw new PayrollNotFoundError("Bulletin introuvable.");
  const period = await periodWithRight(ctx.db, ctx, payslip.periodId, "view");
  await logPayrollView(ctx.scope, ctx.session.id, "Payslip", id);
  return json({ period: { id: period.id, month: period.month, status: period.status, paymentDate: period.paymentDate }, employer: period.employer, data: [payslip] });
});

const amendSchema = z.object({
  variables: z
    .array(
      z.object({
        rubricId: z.string().min(1, "Choisissez une rubrique"),
        amount: z.number().int().nullish(),
        rate: z.number().min(0, "Taux négatif").max(100, "Un taux ne peut pas dépasser 100 %").nullish(),
        quantity: z.number().nullish(),
        note: z.string().max(300).nullish(),
      })
    )
    .max(50),
});

/** Modifie les éléments du mois d'un salarié et recalcule ; une paie en cours de validation revient en préparation. */
export const PUT = payrollRoute(async (req, ctx, { id }) => {
  const { variables } = amendSchema.parse(await req.json());
  const payslip = await ctx.db.payslip.findFirst({ where: { id }, select: { periodId: true, employeeId: true } });
  if (!payslip) throw new PayrollNotFoundError("Bulletin introuvable.");
  const period = await periodWithRight(ctx.db, ctx, payslip.periodId, "edit");
  return json(await amendPayslip(ctx.scope, period, payslip.employeeId, variables, { id: ctx.session.id, name: ctx.session.name }));
});

/** Supprime le bulletin d'un salarié pour ce mois (paie non validée ; motif exigé si le bulletin l'a déjà été). */
export const DELETE = payrollRoute(async (req, ctx, { id }) => {
  const { reason } = z.object({ reason: z.string().max(1000).nullish() }).parse(await req.json().catch(() => ({})));
  const payslip = await ctx.db.payslip.findFirst({ where: { id }, select: { periodId: true, employeeId: true } });
  if (!payslip) throw new PayrollNotFoundError("Bulletin introuvable.");
  const period = await periodWithRight(ctx.db, ctx, payslip.periodId, "edit");
  await removePayslip(ctx.scope, period, payslip.employeeId, { id: ctx.session.id, name: ctx.session.name }, reason);
  return json({ ok: true });
});
