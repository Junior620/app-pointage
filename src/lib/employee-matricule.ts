import { randomInt } from "node:crypto";
import { structureBrand } from "@/lib/brand";
import { INTERN_MATRICULE_CODE } from "@/lib/interns";
import { matriculeServiceCode } from "@/lib/services";
import type { Db } from "@/lib/tenant";

/**
 * Préfixe : STRUCTURE-SERVICE- (STRUCTURE-STG- pour un stagiaire).
 * Suffixe numérique aléatoire, vérifié unique dans l'entreprise.
 */
export async function generateUniqueMatricule(db: Db, service: string, structure: string, intern = false): Promise<string> {
  const dept = intern ? INTERN_MATRICULE_CODE : matriculeServiceCode(service);
  const struct = structureBrand(structure)?.matriculePrefix ?? structure.trim().toUpperCase();
  const prefix = `${struct}-${dept}-`;

  const maxAttempts = 80;
  for (let i = 0; i < maxAttempts; i++) {
    const suffix = String(randomInt(0, 10_000)).padStart(4, "0");
    const candidate = `${prefix}${suffix}`;
    const taken = await db.employee.findFirst({ where: { matricule: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }

  for (let i = 0; i < 40; i++) {
    const suffix = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const candidate = `${prefix}${suffix}`;
    const taken = await db.employee.findFirst({ where: { matricule: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }

  throw new Error("Impossible de générer un matricule unique");
}
