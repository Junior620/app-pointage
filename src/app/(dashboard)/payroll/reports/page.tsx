"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Field";
import { FilterBar, FilterField } from "@/components/ui/FilterBar";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { EmployerSelect } from "@/components/payroll/Pickers";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { useUrlFilters } from "@/lib/use-url-filters";
import { DEDUCTION_CODES, EMPLOYER_CODES, LEGAL_LINE_LABELS, currentMonthKey, fmtMoney, shiftMonth } from "@/lib/payroll/labels";
import { GROUP_LABELS, aggregate, exportReportExcel, exportReportPdf, totalOf, type Agg, type GroupBy, type Report } from "@/lib/payroll/reports-export";
import { cn } from "@/lib/utils";

type View = "deductions" | "employer" | "cost";
const VIEWS: Record<View, string> = { deductions: "Retenues salariales", employer: "Charges patronales", cost: "Coût global" };

function rangeFor(kind: string, anchor: string): [string, string] {
  const [y, m] = anchor.split("-").map(Number);
  if (kind === "quarter") {
    const q0 = Math.floor((m - 1) / 3) * 3 + 1;
    const from = `${y}-${String(q0).padStart(2, "0")}`;
    return [from, shiftMonth(from, 2)];
  }
  if (kind === "year") return [`${y}-01`, `${y}-12`];
  return [anchor, anchor];
}

export default function PayrollReportsPage() {
  return (
    <Suspense fallback={null}>
      <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>
    </Suspense>
  );
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [f, setF] = useUrlFilters({
    structure: (me.employers.length > 1 ? "all" : (me.employers[0]?.structure ?? "")) as string,
    periode: "month",
    mois: shiftMonth(currentMonthKey(), -1),
    par: "employee",
    vue: "deductions",
    provisoires: "",
  });
  const [report, setReport] = useState<Report | null>(null);
  const [from, to] = rangeFor(f.periode, f.mois);
  const by = f.par as GroupBy;
  const view = f.vue as View;

  const load = useCallback(() => {
    const p = new URLSearchParams({ from, to, structure: f.structure });
    if (f.provisoires) p.set("provisoires", "1");
    api<Report>(`/api/payroll/reports?${p}`)
      .then(setReport)
      .catch((e) => toast.error(errorMessage(e)));
  }, [from, to, f.structure, f.provisoires, toast]);
  useEffect(load, [load]);

  const aggs = useMemo(() => (report ? aggregate(report.rows, by) : []), [report, by]);
  const total = aggs.length ? totalOf(aggs) : null;
  const title = `${f.structure === "all" ? "État consolidé" : "État"} · ${VIEWS[view]}`;
  const provisional = report?.rows.some((r) => r.status !== "FINAL") ?? false;

  const cols: { label: string; value: (a: Agg) => number; strong?: boolean }[] =
    view === "deductions"
      ? [
          { label: "Brut", value: (a) => a.gross },
          { label: "Imposable", value: (a) => a.taxable },
          ...DEDUCTION_CODES.map((c) => ({ label: LEGAL_LINE_LABELS[c], value: (a: Agg) => a.deductions[c] ?? 0 })),
          { label: "Autres", value: (a) => a.otherDeductions },
          { label: "Total retenues", value: (a) => a.employeeDeductions, strong: true },
          { label: "Net à payer", value: (a) => a.net },
        ]
      : view === "employer"
        ? [
            { label: "Brut", value: (a) => a.gross },
            ...EMPLOYER_CODES.map((c) => ({ label: LEGAL_LINE_LABELS[c], value: (a: Agg) => a.employer[c] ?? 0 })),
            { label: "Autres", value: (a) => a.otherEmployer },
            { label: "Total charges", value: (a) => a.employerCharges, strong: true },
          ]
        : [
            { label: "Brut", value: (a) => a.gross },
            { label: "Charges patronales", value: (a) => a.employerCharges },
            { label: "Net à payer", value: (a) => a.net },
            { label: "Coût employeur", value: (a) => a.employerCost, strong: true },
          ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="États sociaux et fiscaux"
        description="Alimentés par les bulletins validés : retenues salariales, charges patronales et coût global, par société ou en consolidé."
        actions={
          report &&
          report.rows.length > 0 && (
            <>
              <Button variant="secondary" onClick={() => exportReportExcel(report, by, title).catch((e) => toast.error(errorMessage(e)))}>
                <FileSpreadsheet className="h-4 w-4" /> Excel
              </Button>
              <Button variant="secondary" onClick={() => exportReportPdf(report, by, title, provisional).catch((e) => toast.error(errorMessage(e)))}>
                <FileText className="h-4 w-4" /> PDF
              </Button>
            </>
          )
        }
      />

      <FilterBar>
        <FilterField label="Société">
          <EmployerSelect me={me} value={f.structure} onChange={(structure) => setF({ structure })} allowAll={me.employers.length > 1} />
        </FilterField>
        <FilterField label="Période">
          <Select value={f.periode} onChange={(e) => setF({ periode: e.target.value })}>
            <option value="month">Mois</option>
            <option value="quarter">Trimestre</option>
            <option value="year">Année</option>
          </Select>
        </FilterField>
        <FilterField label={f.periode === "year" ? "Année (un mois de l'année)" : f.periode === "quarter" ? "Un mois du trimestre" : "Mois"}>
          <input
            type="month"
            value={f.mois}
            onChange={(e) => e.target.value && setF({ mois: e.target.value })}
            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </FilterField>
        <FilterField label="Regrouper par">
          <Select value={f.par} onChange={(e) => setF({ par: e.target.value })}>
            {Object.entries(GROUP_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Bulletins">
          <Select value={f.provisoires} onChange={(e) => setF({ provisoires: e.target.value })}>
            <option value="">Validés seulement</option>
            <option value="1">Y compris provisoires</option>
          </Select>
        </FilterField>
      </FilterBar>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setF({ vue: v })}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-medium", view === v ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}
          >
            {VIEWS[v]}
          </button>
        ))}
      </div>

      {!report ? (
        <Skeleton className="h-64 w-full" />
      ) : report.rows.length === 0 ? (
        <Card>
          <EmptyState title="Aucun bulletin sur cette période" description={f.provisoires ? "Aucune paie calculée." : "Aucune paie validée par la DG. Affichez les provisoires pour voir les paies en cours."} />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {provisional && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">Contient des bulletins provisoires.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">{GROUP_LABELS[by]}</th>
                  {cols.map((c) => (
                    <th key={c.label} className="px-2 py-2 text-right">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {aggs.map((a) => (
                  <tr key={a.key} className="border-t border-slate-100">
                    <td className="px-4 py-1.5 first-letter:uppercase">
                      {a.label}
                      {by !== "employee" && <span className="ml-1 text-xs text-slate-400">({a.count})</span>}
                    </td>
                    {cols.map((c) => (
                      <td key={c.label} className={cn("px-2 py-1.5 text-right tabular-nums", c.strong && "font-semibold")}>
                        {fmtMoney(c.value(a))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {total && (
                <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                  <tr>
                    <td className="px-4 py-2">Total ({total.count} bulletins)</td>
                    {cols.map((c) => (
                      <td key={c.label} className="px-2 py-2 text-right tabular-nums">
                        {fmtMoney(c.value(total))}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
