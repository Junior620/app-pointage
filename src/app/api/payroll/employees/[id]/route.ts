import { z } from "zod";
import { payrollRoute, json, employeeWithRight, parseStructure } from "@/lib/payroll/api";
import { assertCan, logPayrollView, PayrollNotFoundError } from "@/lib/payroll/access";
import { changeEmployer } from "@/lib/payroll/transfer";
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

export const PATCH = payrollRoute(async (req, ctx, { id }) => {
  const { db } = ctx;
  const employee = await employeeWithRight(db, ctx, id, "edit");
  const before = await db.payrollProfile.findFirst({ where: { employeeId: id } });
  if (!before) throw new PayrollNotFoundError("Ce salarié n'a pas de dossier paie.");
  const body = await req.json();
  const input = profileSchema.parse(body);
  const { structure: requested } = z.object({ structure: z.string().optional() }).parse(body);
  if (requested && requested !== employee.structure) {
    const structure = parseStructure(ctx, requested);
    assertCan(ctx.access, structure, "edit");
    await changeEmployer(ctx.scope, id, structure, ctx.session.id, input);
  }
  const updated = await db.payrollProfile.update({ where: { id: before.id }, data: toDbFields(input) });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollProfile", entityId: before.id, before, after: updated });
  return json({ data: updated });
});
