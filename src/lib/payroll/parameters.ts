import type { PayrollDayCode } from "@prisma/client";
import type { Db } from "@/lib/tenant";
import type { Bracket, PayrollParams } from "./engine";
import { EXTRA_PARAMETER_DEFS, HS_THRESHOLDS_KEY, PARAMETER_DEFS, UNPAID_CODES_KEY } from "./defaults";
import { PayrollRuleError } from "./access";
import { utcDay } from "./months";

export type HsThreshold = { upTo: number | null; rubric: string };

export type LoadedParams = {
  params: PayrollParams;
  hsThresholds: HsThreshold[];
  unpaidCodes: PayrollDayCode[];
  /** Copie enregistrée avec chaque bulletin : valeurs exactes utilisées. */
  snapshot: { key: string; label: string; value: number | null; table: unknown; effectiveFrom: string; validated: boolean }[];
  /** Paramètres encore « à valider » par la DAF. */
  unvalidated: string[];
};

/** Paramètres en vigueur à une date (le plus récent dont la date d'effet est passée). */
export async function loadParams(db: Db, dateKey: string): Promise<LoadedParams> {
  const date = utcDay(dateKey);
  const rows = await db.payrollParameter.findMany({
    where: { effectiveFrom: { lte: date }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }] },
    orderBy: { effectiveFrom: "desc" },
  });
  const byKey = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!byKey.has(r.key)) byKey.set(r.key, r);

  const params = {} as Record<string, unknown>;
  const snapshot: LoadedParams["snapshot"] = [];
  const unvalidated: string[] = [];
  const allKeys = [...PARAMETER_DEFS.map((d) => d.key), ...EXTRA_PARAMETER_DEFS.map((d) => d.key)];
  for (const key of allKeys) {
    const row = byKey.get(key);
    if (!row) throw new PayrollRuleError(`Paramètre de paie manquant à cette date : ${key}. Complétez Paie › Paramètres.`);
    snapshot.push({
      key,
      label: row.label,
      value: row.value,
      table: row.table,
      effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10),
      validated: row.validated,
    });
    if (!row.validated) unvalidated.push(row.label);
  }
  for (const def of PARAMETER_DEFS) {
    const row = byKey.get(def.key)!;
    params[def.field] = def.table ? ((row.table as Bracket[] | null) ?? []) : (row.value ?? 0);
  }
  const hsThresholds = ((byKey.get(HS_THRESHOLDS_KEY)!.table as HsThreshold[] | null) ?? []).filter((t) => t && t.rubric);
  const unpaidCodes = ((byKey.get(UNPAID_CODES_KEY)!.table as { code: PayrollDayCode }[] | null) ?? []).map((c) => c.code);
  return { params: params as PayrollParams, hsThresholds, unpaidCodes, snapshot, unvalidated };
}
