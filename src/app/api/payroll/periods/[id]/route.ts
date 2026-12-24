import { z } from "zod";
import { payrollRoute, json, periodWithRight } from "@/lib/payroll/api";
import { assertCan } from "@/lib/payroll/access";
import { can } from "@/lib/payroll/rights";
import { applyTransition, computePeriod, deletePeriod, restoreEmployee, TRANSITIONS, type TransitionKey } from "@/lib/payroll/period";
import { excludedEmployees } from "@/lib/payroll/excluded";
import { latestPerEmployee } from "@/lib/payroll/payslips";
import { payrollEmployees } from "@/lib/payroll/attendance-sheet";
import { IN_REVIEW } from "@/lib/payroll/labels";
import { createAuditLog } from "@/lib/audit";

/** Détail d'un mois de paie : bulletins, éléments variables, étapes et actions possibles. */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const { db } = ctx;
  const period = await periodWithRight(db, ctx, id, "view");
  const structure = period.employer.structure;
  const [payslips, variables, employees, rubrics, unvalidated] = await Promise.all([
    db.payslip.findMany({
      where: { periodId: id },
      select: {
        id: true,
        employeeId: true,
        version: true,
        status: true,
        correctsId: true,
        gross: true,
        taxable: true,
        cnpsBase: true,
        employeeDeductions: true,
        employerCharges: true,
        net: true,
        employerCost: true,
        computedAt: true,
        snapshot: true,
        employee: { select: { firstName: true, lastName: true } },
      },
      orderBy: [{ employee: { lastName: "asc" } }, { version: "desc" }],
    }),
    db.payrollVariable.findMany({
      where: { periodId: id },
      include: { rubric: { select: { code: true, name: true, kind: true, calcMode: true } }, employee: { select: { firstName: true, lastName: true } } },
      orderBy: [{ employee: { lastName: "asc" } }, { createdAt: "asc" }],
    }),
    payrollEmployees(db, structure, period.month),
    db.payrollRubric.findMany({
      where: { active: true, OR: [{ system: false }, { code: { in: ["HS1", "HS2", "HS3", "HS4"] } }] },
      select: { id: true, code: true, name: true, kind: true, calcMode: true, frequency: true, defaultRate: true },
      orderBy: { sortOrder: "asc" },
    }),
    db.payrollParameter.count({ where: { validated: false } }),
  ]);
  const current = latestPerEmployee(payslips);
  const actions = (Object.keys(TRANSITIONS) as TransitionKey[])
    .filter((k) => TRANSITIONS[k].from.includes(period.status) && can(ctx.access, structure, TRANSITIONS[k].right))
    .map((k) => ({ key: k, label: TRANSITIONS[k].label, needsComment: !!TRANSITIONS[k].needsComment, back: TRANSITIONS[k].to === "PREPARATION" }));
  return json({
    period,
    payslips: current.map(({ snapshot, ...p }) => ({
      ...p,
      payrollMatricule: (snapshot as { employee?: { payrollMatricule?: string } })?.employee?.payrollMatricule ?? "",
      effectiveDays: (snapshot as { attendance?: { effectiveDays?: number } })?.attendance?.effectiveDays ?? null,
    })),
    history: payslips.filter((p) => !current.includes(p)).map(({ snapshot: _s, ...p }) => p),
    variables,
    employees: employees.map((e) => ({ id: e.id, name: `${e.lastName} ${e.firstName}`, payrollMatricule: e.payrollProfile?.payrollMatricule })),
    rubrics,
    excluded: [...excludedEmployees(period.history)].map(([employeeId, name]) => ({ id: employeeId, name })),
    actions,
    canEdit: can(ctx.access, structure, "edit") && period.status === "PREPARATION",
    // Tant que rien n'est validé, la RH peut modifier ou supprimer, même une paie déjà envoyée au contrôle.
    canAmend: can(ctx.access, structure, "edit") && (period.status === "PREPARATION" || IN_REVIEW.includes(period.status)),
    canTransfer: can(ctx.access, structure, "transfer"),
    unvalidatedParameters: unvalidated,
  });
});

const actionSchema = z.object({ action: z.string(), comment: z.string().max(1000).nullish(), employeeId: z.string().optional() });

/** Date de paiement, calcul (« compute ») ou passage d'étape du circuit de validation. */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  const { action, comment, employeeId } = actionSchema.parse(await req.json());
  const period = await periodWithRight(ctx.db, ctx, id, "view");
  if (action === "paymentDate") {
    assertCan(ctx.access, period.employer.structure, "edit");
    const value = comment?.trim() || null;
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return json({ error: "Date invalide" }, 400);
    const updated = await ctx.db.payrollPeriod.update({ where: { id }, data: { paymentDate: value ? new Date(`${value}T00:00:00.000Z`) : null } });
    return json({ data: updated });
  }
  if (action === "restore") {
    assertCan(ctx.access, period.employer.structure, "edit");
    await restoreEmployee(ctx.scope, period, employeeId ?? "", { id: ctx.session.id, name: ctx.session.name });
    return json({ ok: true });
  }
  if (action === "compute") {
    assertCan(ctx.access, period.employer.structure, "edit");
    const res = await computePeriod(ctx.scope, id);
    await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "PAYROLL_COMPUTE", entity: "PayrollPeriod", entityId: id, after: { count: res.count, warnings: res.warnings } });
    return json(res);
  }
  if (!(action in TRANSITIONS)) return json({ error: "Action inconnue" }, 400);
  const t = TRANSITIONS[action as TransitionKey];
  assertCan(ctx.access, period.employer.structure, t.right);
  const updated = await applyTransition(ctx.scope, period, action as TransitionKey, { id: ctx.session.id, name: ctx.session.name }, comment);
  return json({ data: updated });
});

/** Supprime une paie entamée mais jamais validée. */
export const DELETE = payrollRoute(async (_req, ctx, { id }) => {
  const period = await periodWithRight(ctx.db, ctx, id, "edit");
  await deletePeriod(ctx.scope, period, { id: ctx.session.id, name: ctx.session.name });
  return json({ ok: true });
});
