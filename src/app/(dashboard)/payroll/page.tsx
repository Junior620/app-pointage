"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Banknote, Building2, CalendarDays, HandCoins, LogIn, LogOut, ShieldAlert, ShieldCheck, Users, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { StatTile } from "@/components/ui/StatTile";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/EmptyState";
import { buttonClasses } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toaster";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { DAY_CODES, PAYROLL_ROLE_LABELS, PERIOD_STATUS_ORDER, fmtMoney, monthLabel } from "@/lib/payroll/labels";
import { PeriodStatusBadge } from "@/components/payroll/status";
import type { PayrollDayCode, PayrollPeriodStatus } from "@prisma/client";

type Trend = { structure: string; month: string; status: PayrollPeriodStatus; count: number; gross: number; employerCharges: number; employerCost: number; net: number; cnpsEmployee: number; cnpsEmployer: number };
type Dashboard = {
  month: string;
  structures: string[];
  headcount: Record<string, number>;
  total: number;
  byDepartment: Record<string, number>;
  entries: { year: number; month: number };
  exits: { year: number; month: number };
  onLeaveToday: { code: PayrollDayCode; name: string; structure: string }[];
  trend: Trend[];
  statusCount: Partial<Record<PayrollPeriodStatus, number>>;
  alerts: { kind: string; employeeId: string; label: string; date: string }[];
  unvalidatedParameters: number;
};

export default function PayrollDashboardPage() {
  return <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>;
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [data, setData] = useState<Dashboard | null>(null);

  useEffect(() => {
    api<Dashboard>("/api/payroll/dashboard")
      .then(setData)
      .catch((e) => toast.error(errorMessage(e)));
  }, [toast]);

  if (!data) return <Skeleton className="h-96 w-full" />;

  // Dernier mois calculé par société (masse salariale « actuelle »).
  const latest = new Map<string, Trend>();
  for (const t of data.trend) if (t.count > 0) latest.set(t.structure, t);
  const lastRows = [...latest.values()];
  const sum = (k: keyof Pick<Trend, "gross" | "employerCharges" | "employerCost" | "net" | "cnpsEmployee" | "cnpsEmployer">) => lastRows.reduce((a, t) => a + t[k], 0);
  const money = (n: number) => (lastRows.length ? fmtMoney(n) : "–");
  const lastMonths = [...new Set(lastRows.map((t) => t.month))].sort();
  const period = lastRows.length ? `${lastMonths.map(monthLabel).join(", ")} · FCFA` : "Aucune paie calculée";
  const months = [...new Set(data.trend.map((t) => t.month))].sort();
  const maxCost = Math.max(1, ...months.map((m) => data.trend.filter((t) => t.month === m).reduce((a, t) => a + t.employerCost, 0)));
  const legalName = (s: string) => me.employers.find((e) => e.structure === s)?.legalName ?? s;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Synthèse paie"
        description="Effectifs, masse salariale, charges et état des paies de chaque société."
        actions={
          <Link href="/payroll/periods" className={buttonClasses({ variant: "primary" })}>
            Paie du mois
            <ArrowRight className="h-4 w-4" />
          </Link>
        }
      />

      {data.unvalidatedParameters > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <p>
            <strong>{data.unvalidatedParameters} paramètre(s) légal(aux) à valider.</strong> Les taux et barèmes pré-remplis (CNPS, IRPP, CAC, RAV, TDL…) doivent être
            confirmés par la DAF ou un expert-comptable avant la première vraie paie.{" "}
            <Link href="/payroll/settings?onglet=parametres" className="font-semibold underline">
              Voir les paramètres
            </Link>
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <StatTile icon={Users} label="Effectif" value={data.total} tone="brand" sub={Object.entries(data.headcount).map(([s, n]) => `${legalName(s)} ${n}`).join(" · ")} href="/payroll/employees" />
        <StatTile icon={Wallet} label="Salaire brut global" value={money(sum("gross"))} tone="violet" sub={period} />
        <StatTile
          icon={ShieldCheck}
          label="CNPS globale"
          value={money(sum("cnpsEmployee") + sum("cnpsEmployer"))}
          tone="success"
          sub={lastRows.length ? `Salariés ${fmtMoney(sum("cnpsEmployee"))} · employeur ${fmtMoney(sum("cnpsEmployer"))}` : period}
        />
        <StatTile icon={Banknote} label="Charges patronales globales" value={money(sum("employerCharges"))} tone="warning" sub={period} />
        <StatTile icon={HandCoins} label="Net à payer global" value={money(sum("net"))} tone="brand" sub={period} />
        <StatTile icon={Building2} label="Coût global employeur" value={money(sum("employerCost"))} tone="info" sub={period} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Coût employeur sur 12 mois" description="Somme des bulletins de chaque mois (provisoires compris), en FCFA." />
          <CardBody>
            {months.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune paie sur les 12 derniers mois.</p>
            ) : (
              <ul className="space-y-2">
                {months.map((m) => {
                  const rows = data.trend.filter((t) => t.month === m);
                  const total = rows.reduce((a, t) => a + t.employerCost, 0);
                  return (
                    <li key={m} className="grid grid-cols-[7rem_1fr_7rem] items-center gap-3 text-sm">
                      <span className="text-slate-600 first-letter:uppercase">{monthLabel(m)}</span>
                      <span className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                        {rows.map((t) => (
                          <span
                            key={t.structure}
                            className={t.structure === "SCPB" ? "bg-scpb-500" : t.structure === "AFREXIA" ? "bg-afrexia-500" : "bg-goldenbeans-500"}
                            style={{ width: `${(t.employerCost / maxCost) * 100}%` }}
                            title={`${legalName(t.structure)} : ${fmtMoney(t.employerCost)} FCFA`}
                          />
                        ))}
                      </span>
                      <span className="text-right font-medium tabular-nums text-slate-900">{fmtMoney(total)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Paies" description="Mois de paie des 12 derniers mois, par étape." />
          <CardBody>
            <ul className="space-y-2 text-sm">
              {PERIOD_STATUS_ORDER.map((s) => (
                <li key={s} className="flex items-center justify-between">
                  <PeriodStatusBadge status={s} />
                  <span className="font-semibold tabular-nums">{data.statusCount[s] ?? 0}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Mouvements" description={`Année ${data.month.slice(0, 4)}`} />
          <CardBody className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <LogIn className="h-3.5 w-3.5" /> Entrées
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-800">{data.entries.year}</p>
              <p className="text-xs text-emerald-700">dont {data.entries.month} ce mois</p>
            </div>
            <div className="rounded-xl bg-slate-100 p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <LogOut className="h-3.5 w-3.5" /> Sorties
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-800">{data.exits.year}</p>
              <p className="text-xs text-slate-600">dont {data.exits.month} ce mois</p>
            </div>
            <div className="col-span-2">
              <p className="mb-1.5 text-xs font-medium text-slate-500">Par département</p>
              <ul className="space-y-1 text-sm">
                {Object.entries(data.byDepartment)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 6)
                  .map(([d, n]) => (
                    <li key={d} className="flex justify-between">
                      <span className="truncate text-slate-700">{d}</span>
                      <span className="font-medium tabular-nums">{n}</span>
                    </li>
                  ))}
              </ul>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Absences et congés aujourd'hui" icon={<CalendarDays className="h-4 w-4" />} />
          <CardBody>
            {data.onLeaveToday.length === 0 ? (
              <p className="text-sm text-slate-500">Personne d&apos;absent dans les présences paie du jour.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {data.onLeaveToday.map((d, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span className="truncate">{d.name}</span>
                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${DAY_CODES[d.code].className}`}>{DAY_CODES[d.code].label}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Alertes" icon={<AlertTriangle className="h-4 w-4 text-amber-600" />} description="Fins de contrat (45 j), fins d'essai (20 j), dossiers incomplets." />
          <CardBody>
            {data.alerts.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune échéance proche.</p>
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto text-sm">
                {data.alerts.map((a, i) => (
                  <li key={i}>
                    <Link href={`/payroll/employees/${a.employeeId}`} className="flex items-start justify-between gap-2 rounded-lg px-1 py-0.5 hover:bg-slate-50">
                      <span className="text-slate-700">{a.label}</span>
                      {a.date && <span className="shrink-0 text-xs text-slate-500">{a.date.split("-").reverse().join("/")}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-slate-500">
        {me.employers.map((e) => (
          <span key={e.structure} className="flex items-center gap-1.5">
            <StructureBadge value={e.structure} /> votre profil : {me.access[e.structure] ? PAYROLL_ROLE_LABELS[me.access[e.structure]!] : "—"}
          </span>
        ))}
      </div>
    </div>
  );
}
