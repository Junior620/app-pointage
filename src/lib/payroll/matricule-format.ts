import { matriculeServiceCode } from "../services";

/**
 * Matricule paie : STRUCTURE/DÉPARTEMENT/NUMÉRO D'ORDRE/ANNÉE D'EMBAUCHE, ex. SCPB/LOGI/001/2024.
 * Département : 4 premières lettres (comme le matricule pointage), « GEN » à défaut.
 * Année : celle de l'embauche, à défaut l'année en cours.
 */
export function formatPayrollMatricule(prefix: string, department: string | null | undefined, order: number, hireDate: Date | string | null | undefined): string {
  const year = hireDate ? new Date(hireDate).getUTCFullYear() : NaN;
  const y = Number.isFinite(year) && year > 1900 ? year : new Date().getFullYear();
  return `${prefix}/${matriculeServiceCode(department ?? "")}/${String(order).padStart(3, "0")}/${y}`;
}
