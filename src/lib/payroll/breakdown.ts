import type { PayLine } from "./engine";
import { fmtMoney } from "./labels";

/** Détail des totaux d'un bulletin (brut, imposable, base CNPS, net) à partir de ses lignes. */
export type Flags = { gross: boolean; taxable: boolean; cnps: boolean };
export type TotalKey = "gross" | "taxable" | "cnps" | "net";
export type BreakdownRow = { label: string; amount: number; hint?: string };
export type Breakdown = { rows: BreakdownRow[]; total: number; expected: number; excluded?: BreakdownRow[]; excludedTitle?: string; note?: string; formula?: boolean };
type Slip = { gross: number; taxable: number; cnpsBase: number; net: number; lines: PayLine[]; parameters?: { totals?: { cnpsCappedBase?: number } } };

export function breakdown(slip: Slip, flagsOf: (l: PayLine) => Flags): Record<TotalKey, Breakdown> {
  const earnings = slip.lines.filter((l) => l.section === "GAIN" || l.section === "BENEFIT");
  const row = (l: PayLine): BreakdownRow => ({ label: l.label, amount: l.gain, hint: l.section === "BENEFIT" ? "avantage en nature" : l.outOfGross ? "hors brut" : undefined });
  const part = (k: keyof Flags, expected: number, excludedTitle: string, note?: string): Breakdown => {
    const inc = earnings.filter((l) => flagsOf(l)[k]);
    return {
      rows: inc.map(row),
      total: inc.reduce((a, l) => a + l.gain, 0),
      expected,
      excluded: earnings.filter((l) => !flagsOf(l)[k]).map(row),
      excludedTitle,
      note,
    };
  };
  const capped = slip.parameters?.totals?.cnpsCappedBase;

  const netRows: BreakdownRow[] = [{ label: "Salaire brut", amount: slip.gross }];
  for (const l of earnings) {
    const f = flagsOf(l);
    if (l.section === "BENEFIT" && f.gross) netRows.push({ label: l.label, amount: -l.gain, hint: "avantage en nature : compté dans le brut, non versé" });
    if (l.section === "GAIN" && !f.gross) netRows.push({ label: l.label, amount: l.gain, hint: "versé en plus du brut" });
  }
  for (const l of slip.lines.filter((x) => x.section === "DEDUCTION" || x.section === "OTHER_DEDUCTION")) {
    if (l.deduction) netRows.push({ label: l.label, amount: -l.deduction, hint: l.section === "DEDUCTION" ? "retenue légale" : "autre retenue" });
  }

  return {
    gross: part("gross", slip.gross, "Non compris dans le brut"),
    taxable: part("taxable", slip.taxable, "Non imposables (exclus)", "Base de l'IRPP, du CAC et du crédit foncier."),
    cnps: part(
      "cnps",
      slip.cnpsBase,
      "Non soumis à la CNPS (exclus)",
      capped != null && capped < slip.cnpsBase ? `Plafond CNPS : la pension vieillesse est calculée sur ${fmtMoney(capped)} FCFA.` : undefined
    ),
    net: { rows: netRows, total: netRows.reduce((a, r) => a + r.amount, 0), expected: slip.net, formula: true },
  };
}


/** Rubriques des lignes (enregistrées sur le bulletin depuis l'ajout de `counts`). */
export function lineFlags(l: PayLine, fallback?: Record<string, Flags> | null): Flags {
  return l.counts ?? fallback?.[l.code] ?? { gross: l.section === "GAIN" && !l.outOfGross, taxable: true, cnps: true };
}
