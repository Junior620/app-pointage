import { z } from "zod";
import { payrollRoute, json, employeeWithRight, parseStructure } from "@/lib/payroll/api";
import { assertCan, logPayrollView, PayrollNotFoundError, PayrollRuleError } from "@/lib/payroll/access";
import { nextPayrollMatricule } from "@/lib/payroll/matricule";
import { monthLabel } from "@/lib/payroll/labels";
import { profileSchema, toDbFields } from "@/lib/payroll/schemas";
import { createAuditLog } from "@/lib/audit";

/** Dossier paie complet d'un salarié (consultation journalisée). */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const { db } = ctx;
  const employee = await employeeWithRight(db, ctx, id, "view");
  const profile = await db.payrollProfile.findFirst({ where: { employeeId: id }, include: { manager: { select: { id: true, firstName: true, lastName: true } } } });
  if (!profile) throw new PayrollNotFoundError("Ce salarié n'a pas de dossier paie.");

  const [contracts, items, loans, documents, payslips, managers, rubrics] = await Promise.all([
    db.payrollContract.findMany({ where: { employeeId: id }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }] }),
    db.payrollEmployeeItem.findMany({ where: { employeeId: id }, include: { rubric: true }, orderBy: [{ validFrom: "desc" }] }),
    db.payrollLoan.findMany({ where: { employeeId: id }, include: { installments: { select: { amount: true, period: { select: { month: true } } } } }, orderBy: { grantedAt: "desc" } }),
    db.payrollDocument.findMany({ where: { employeeId: id }, orderBy: { createdAt: "desc" } }),
    db.payslip.findMany({
      where: { employeeId: id },
      select: { id: true, version: true, status: true, gross: true, net: true, employerCost: true, correctsId: true, finalizedAt: true, period: { select: { id: true, month: true, status: true } } },
      orderBy: [{ period: { month: "desc" } }, { version: "desc" }],
    }),
    db.employee.findMany({
      where: { structure: employee.structure, id: { not: id }, active: true },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: "asc" }],
    }),
    db.payrollRubric.findMany({ where: { active: true, kind: { in: ["GAIN", "DEDUCTION", "EMPLOYER", "INFO"] } }, orderBy: [{ sortOrder: "asc" }] }),
  ]);
  const entityIds = [id, profile.id, ...contracts.map((c) => c.id), ...items.map((i) => i.id), ...loans.map((l) => l.id)];
  const history = await db.auditLog.findMany({
    where: { entityId: { in: entityIds }, action: { not: "VIEW" } },
    include: { actor: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  await logPayrollView(ctx.scope, ctx.session.id, "PayrollProfile", profile.id);
  return json({ employee, profile, contracts, items, loans, documents, payslips, managers, rubrics, history });
});

/** Paies en cours de validation : le salarié ne peut pas changer de société tant qu'elles ne sont pas terminées. */
const IN_REVIEW = ["CONTROLE_RH", "VERIFICATION_DAF", "VALIDATION_DG"] as const;

export const PATCH = payrollRoute(async (req, ctx, { id }) => {
  const { db } = ctx;
  const employee = await employeeWithRight(db, ctx, id, "edit");
  const before = await db.payrollProfile.findFirst({ where: { employeeId: id } });
  if (!before) throw new PayrollNotFoundError("Ce salarié n'a pas de dossier paie.");
  const body = await req.json();
  const input = profileSchema.parse(body);
  const { structure: requested } = z.object({ structure: z.string().optional() }).parse(body);

  // Changement de société : nouveau matricule dans la série de la nouvelle société.
  let payrollMatricule: string | undefined;
  if (requested && requested !== employee.structure) {
    const structure = parseStructure(ctx, requested);
    assertCan(ctx.access, structure, "edit");
    const blocking = await db.payslip.findFirst({
      where: { employeeId: id, period: { status: { in: [...IN_REVIEW] }, employer: { structure: employee.structure } } },
      select: { period: { select: { month: true } } },
    });
    if (blocking) {
      throw new PayrollRuleError(
        `La paie de ${monthLabel(blocking.period.month)} est en cours de validation dans la société actuelle : terminez-la ou renvoyez-la en préparation avant de changer de société.`
      );
    }
    // Bulletins provisoires d'un mois encore en préparation dans l'ancienne société : ils n'ont plus lieu d'être.
    await db.payslip.deleteMany({
      where: { employeeId: id, status: "DRAFT", period: { status: "PREPARATION", employer: { structure: employee.structure } } },
    });
    payrollMatricule = await nextPayrollMatricule(db, structure, {
      department: input.department || before.department || employee.service,
      hireDate: input.hireDate || before.hireDate,
    });
    await db.employee.update({ where: { id }, data: { structure } });
    await createAuditLog(ctx.scope, {
      actorId: ctx.session.id,
      action: "UPDATE",
      entity: "Employee",
      entityId: id,
      before: { structure: employee.structure, payrollMatricule: before.payrollMatricule },
      after: { structure, payrollMatricule, source: "payroll" },
    });
  }

  const updated = await db.payrollProfile.update({
    where: { id: before.id },
    data: { ...(toDbFields(input) as object), ...(payrollMatricule && { payrollMatricule }) },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollProfile", entityId: before.id, before, after: updated });
  return json({ data: updated });
});
