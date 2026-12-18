import type { Payslip } from "@prisma/client";

/** Bulletin en vigueur par salarié : dernière version non remplacée (provisoire ou définitive). */
export function latestPerEmployee<T extends Pick<Payslip, "employeeId" | "version" | "status">>(rows: T[]): T[] {
  const best = new Map<string, T>();
  for (const r of rows) {
    if (r.status === "SUPERSEDED") continue;
    const cur = best.get(r.employeeId);
    if (!cur || r.version > cur.version) best.set(r.employeeId, r);
  }
  return [...best.values()];
}
