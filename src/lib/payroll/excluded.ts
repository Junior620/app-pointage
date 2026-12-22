/**
 * Salariés retirés de la paie d'un mois (bulletin supprimé), d'après l'historique de la période :
 * identifiant → nom. La dernière action sur un salarié l'emporte.
 */
export function excludedEmployees(history: unknown): Map<string, string> {
  const out = new Map<string, string>();
  for (const h of (Array.isArray(history) ? history : []) as { action?: string; employeeId?: string; employeeName?: string }[]) {
    if (!h.employeeId) continue;
    if (h.action === "removePayslip") out.set(h.employeeId, h.employeeName ?? "");
    else if (h.action === "restoreEmployee") out.delete(h.employeeId);
  }
  return out;
}
