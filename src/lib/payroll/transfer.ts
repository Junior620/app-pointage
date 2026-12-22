/** Passage d'un salarié d'une société à une autre (nouveau matricule paie, rattachement pointage). */
import type { Structure } from "@prisma/client";
import { createAuditLog } from "@/lib/audit";
import type { TenantScope } from "@/lib/tenant";
import { PayrollNotFoundError, PayrollRuleError } from "./access";
import { monthLabel } from "./labels";
import { nextPayrollMatricule } from "./matricule";

/** Paies en cours de validation (VALIDATION_DG : ancienne étape, encore possible sur une paie d'avant sa suppression). */
const IN_REVIEW = ["CONTROLE_RH", "VERIFICATION_DAF", "VALIDATION_DG"] as const;

/** Les droits sur les deux sociétés sont à vérifier par l'appelant. Renvoie le nouveau matricule paie. */
export async function changeEmployer(
  scope: TenantScope,
  employeeId: string,
  structure: Structure,
  actorId: string,
  who: { department?: string | null; hireDate?: Date | string | null } = {}
): Promise<string> {
  const { db } = scope;
  const employee = await db.employee.findFirst({ where: { id: employeeId } });
  const profile = await db.payrollProfile.findFirst({ where: { employeeId } });
  if (!employee || !profile) throw new PayrollNotFoundError("Ce salarié n'a pas de dossier paie.");
  if (employee.structure === structure) return profile.payrollMatricule;

  const blocking = await db.payslip.findFirst({
    where: { employeeId, period: { status: { in: [...IN_REVIEW] }, employer: { structure: employee.structure } } },
    select: { period: { select: { month: true } } },
  });
  if (blocking) {
    throw new PayrollRuleError(
      `La paie de ${monthLabel(blocking.period.month)} est en cours de validation dans la société actuelle : terminez-la ou renvoyez-la en préparation avant de changer de société.`
    );
  }

  const payrollMatricule = await nextPayrollMatricule(db, structure, {
    department: who.department || profile.department || employee.service,
    hireDate: who.hireDate || profile.hireDate,
  });

  // Mois encore en préparation dans l'ancienne société : le bulletin provisoire n'a plus lieu d'être, et
  // l'échéance de prêt qu'il portait ne doit pas compter comme remboursée.
  const drafts = await db.payslip.findMany({
    where: { employeeId, status: "DRAFT", period: { status: "PREPARATION", employer: { structure: employee.structure } } },
    select: { id: true, periodId: true, correctsId: true },
  });
  if (drafts.length) {
    await db.payslip.deleteMany({ where: { id: { in: drafts.map((d) => d.id) } } });
    const emptied = drafts.filter((d) => !d.correctsId).map((d) => d.periodId);
    await db.payrollVariable.deleteMany({ where: { employeeId, periodId: { in: emptied }, source: { in: ["LOAN", "ATTENDANCE"] } } });
  }

  await db.employee.update({ where: { id: employeeId }, data: { structure } });
  await db.payrollProfile.update({ where: { id: profile.id }, data: { payrollMatricule } });
  await createAuditLog(scope, {
    actorId,
    action: "UPDATE",
    entity: "Employee",
    entityId: employeeId,
    before: { structure: employee.structure, payrollMatricule: profile.payrollMatricule },
    after: { structure, payrollMatricule, source: "payroll" },
  });
  return payrollMatricule;
}
