"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import type { PayslipDoc } from "@/lib/payroll/payslip-pdf";
import { breakdown, lineFlags, type Flags, type TotalKey as Key } from "@/lib/payroll/breakdown";
import { fmtMoney } from "@/lib/payroll/labels";
import { cn } from "@/lib/utils";
import { api } from "./use-payroll";

type RubricFlags = { code: string; inGross: boolean; taxable: boolean; cnps: boolean };

const TITLES: Record<Key, string> = { gross: "Brut", taxable: "Imposable", cnps: "Base CNPS", net: "Net à payer" };

/** Bulletins calculés avant l'ajout de `counts` : on reprend les réglages actuels des rubriques. */
let rubricCache: Promise<RubricFlags[]> | null = null;
function useRubricFlags(needed: boolean): Record<string, Flags> | null {
  const [flags, setFlags] = useState<Record<string, Flags> | null>(null);
  useEffect(() => {
    if (!needed) return;
    rubricCache ??= api<{ data: RubricFlags[] }>("/api/payroll/rubrics")
      .then((r) => r.data)
      .catch(() => []);
    let alive = true;
    rubricCache.then((rows) => alive && setFlags(Object.fromEntries(rows.map((r) => [r.code, { gross: r.inGross, taxable: r.taxable, cnps: r.cnps }]))));
    return () => {
      alive = false;
    };
  }, [needed]);
  return flags;
}

/** Totaux d'un bulletin ; un clic affiche les lignes qui composent chacun. */
export function PayslipTotals({ slip }: { slip: PayslipDoc }) {
  const [open, setOpen] = useState<Key | null>(null);
  const legacy = slip.lines.some((l) => (l.section === "GAIN" || l.section === "BENEFIT") && !l.counts);
  const rubricFlags = useRubricFlags(legacy);
  const details = useMemo(
    () =>
      breakdown(slip, (l) => lineFlags(l, rubricFlags)),
    [slip, rubricFlags]
  );
  const values: Record<Key, number> = { gross: slip.gross, taxable: slip.taxable, cnps: slip.cnpsBase, net: slip.net };
  const d = open ? details[open] : null;

  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(TITLES) as Key[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setOpen(open === k ? null : k)}
            aria-expanded={open === k}
            className={cn(
              "rounded-lg px-2 py-1.5 text-left transition hover:bg-white hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
              open === k && "bg-white shadow-sm ring-1 ring-brand-300"
            )}
          >
            <span className="flex items-center gap-1 text-slate-600">
              {TITLES[k]}
              <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", open === k && "rotate-180")} />
            </span>
            <strong className={cn("block tabular-nums", k === "net" ? "text-brand-700" : "text-slate-900")}>{fmtMoney(values[k])}</strong>
          </button>
        ))}
      </div>

      {open && d && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {d.formula ? "Calcul du net à payer" : `Composition : ${TITLES[open].toLowerCase()}`}
          </p>
          <table className="w-full">
            <tbody>
              {d.rows.map((r, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-1">
                    {r.label}
                    {r.hint && <span className="ml-1.5 text-xs text-slate-500">({r.hint})</span>}
                  </td>
                  <td className={cn("w-32 py-1 text-right tabular-nums", r.amount < 0 && "text-red-700")}>
                    {d.formula && i > 0 ? (r.amount < 0 ? "− " : "+ ") : ""}
                    {fmtMoney(d.formula && i > 0 ? Math.abs(r.amount) : r.amount)}
                  </td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="pt-2">{d.formula ? "= Net à payer" : `Total ${TITLES[open].toLowerCase()}`}</td>
                <td className="pt-2 text-right tabular-nums">{fmtMoney(d.expected)}</td>
              </tr>
            </tbody>
          </table>
          {d.note && <p className="mt-2 text-xs text-slate-500">{d.note}</p>}
          {d.excluded && d.excluded.length > 0 && (
            <div className="mt-3">
              <p className="mb-1 text-xs font-medium text-slate-500">{d.excludedTitle}</p>
              <ul className="space-y-0.5 text-xs text-slate-500">
                {d.excluded.map((r, i) => (
                  <li key={i} className="flex justify-between">
                    <span>{r.label}</span>
                    <span className="tabular-nums">{fmtMoney(r.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {Math.abs(d.total - d.expected) > 1 && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Le détail ({fmtMoney(d.total)}) diffère du total enregistré : les réglages des rubriques ont changé depuis le calcul. Recalculez la paie pour mettre le bulletin à jour.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
