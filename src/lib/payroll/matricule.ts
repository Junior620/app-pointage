import type { Structure } from "@prisma/client";
import type { Db } from "@/lib/tenant";
import { formatPayrollMatricule } from "./matricule-format";
import { PayrollRuleError } from "./access";

export { formatPayrollMatricule };

/** Matricule paie suivant de l'employeur ; le numéro d'ordre suit une série par société. */
export async function nextPayrollMatricule(
  db: Db,
  structure: Structure,
  who: { department?: string | null; hireDate?: Date | string | null }
): Promise<string> {
  const employer = await db.payrollEmployer.findFirst({ where: { structure } });
  if (!employer) throw new PayrollRuleError("Fiche employeur manquante pour cette société (Paie › Paramètres).");
  for (let i = 0; i < 50; i++) {
    const updated = await db.payrollEmployer.update({ where: { id: employer.id }, data: { nextMatricule: { increment: 1 } } });
    const candidate = formatPayrollMatricule(updated.matriculePrefix, who.department, updated.nextMatricule - 1, who.hireDate);
    const taken = await db.payrollProfile.findFirst({ where: { payrollMatricule: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new PayrollRuleError("Impossible de générer un matricule paie unique.");
}
