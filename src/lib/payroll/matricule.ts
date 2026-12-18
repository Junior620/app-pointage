import type { Structure } from "@prisma/client";
import type { Db } from "@/lib/tenant";
import { PayrollRuleError } from "./access";

/** Matricule paie suivant de l'employeur : PRÉFIXE-001, série distincte par société. */
export async function nextPayrollMatricule(db: Db, structure: Structure): Promise<string> {
  const employer = await db.payrollEmployer.findFirst({ where: { structure } });
  if (!employer) throw new PayrollRuleError("Fiche employeur manquante pour cette société (Paie › Paramètres).");
  for (let i = 0; i < 50; i++) {
    const updated = await db.payrollEmployer.update({ where: { id: employer.id }, data: { nextMatricule: { increment: 1 } } });
    const candidate = `${updated.matriculePrefix}-${String(updated.nextMatricule - 1).padStart(3, "0")}`;
    const taken = await db.payrollProfile.findFirst({ where: { payrollMatricule: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new PayrollRuleError("Impossible de générer un matricule paie unique.");
}
