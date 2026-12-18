"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, FileText, Search } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { FilterBar, FilterField } from "@/components/ui/FilterBar";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { EmployerSelect } from "@/components/payroll/Pickers";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { useDebouncedCommit, useUrlFilters } from "@/lib/use-url-filters";
import { downloadPayslips, type PayslipBatch } from "@/lib/payroll/payslip-pdf";
import { CONTRACT_TYPE_LABELS, fmtMoney, monthLabel } from "@/lib/payroll/labels";

type Emp = { id: string; firstName: string; lastName: string; structure: string; payrollProfile: { payrollMatricule: string } | null };
type Result = {
  payslips: { id: string; version: number; status: "FINAL" | "SUPERSEDED"; net: number; period: { id: string; month: string }; employee: Emp }[];
  documents: { id: string; type: string; name: string; createdAt: string; employee: Emp }[];
  contracts: { id: string; type: keyof typeof CONTRACT_TYPE_LABELS; isAmendment: boolean; startDate: string; endDate: string | null; baseSalary: number; employee: Emp }[];
};

const who = (e: Emp) => (
  <Link href={`/payroll/employees/${e.id}`} className="hover:text-brand-700">
    <span className="font-medium">
      {e.lastName} {e.firstName}
    </span>{" "}
    <span className="font-mono text-xs text-slate-500">{e.payrollProfile?.payrollMatricule}</span>
  </Link>
);
const d = (v: string | null) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "…");

export default function PayrollArchivesPage() {
  return (
    <Suspense fallback={null}>
      <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>
    </Suspense>
  );
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [f, setF] = useUrlFilters({ structure: (me.employers.length > 1 ? "all" : (me.employers[0]?.structure ?? "")) as string, q: "", type: "all", from: "", to: "" });
  const [search, setSearch] = useState(f.q);
  const commit = useDebouncedCommit((q) => setF({ q }));
  const [data, setData] = useState<Result | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    api<Result>(`/api/payroll/archives?${p}`)
      .then(setData)
      .catch((e) => toast.error(errorMessage(e)));
  }, [f, toast]);
  useEffect(load, [load]);

  const download = async (s: Result["payslips"][number]) => {
    try {
      const b = await api<PayslipBatch>(`/api/payroll/payslips/${s.id}`);
      await downloadPayslips(b, `bulletin-${s.employee.payrollProfile?.payrollMatricule ?? s.employee.id}-${s.period.month}-v${s.version}.pdf`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Archives paie" description="Bulletins validés (y compris les versions remplacées par une régularisation), contrats et pièces jointes. Rien n'est supprimé." />
      <FilterBar>
        <FilterField label="Recherche" className="sm:col-span-2 lg:min-w-[240px] lg:flex-1">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="search"
              className="pl-9"
              placeholder="Nom, matricule paie ou pointage…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                commit(e.target.value);
              }}
            />
          </div>
        </FilterField>
        <FilterField label="Société">
          <EmployerSelect me={me} value={f.structure} onChange={(structure) => setF({ structure })} allowAll={me.employers.length > 1} />
        </FilterField>
        <FilterField label="Type">
          <Select value={f.type} onChange={(e) => setF({ type: e.target.value })}>
            <option value="all">Tout</option>
            <option value="payslip">Bulletins</option>
            <option value="contract">Contrats</option>
            <option value="document">Pièces jointes</option>
          </Select>
        </FilterField>
        <FilterField label="Du mois">
          <Input type="month" value={f.from} onChange={(e) => setF({ from: e.target.value })} />
        </FilterField>
        <FilterField label="Au mois">
          <Input type="month" value={f.to} onChange={(e) => setF({ to: e.target.value })} />
        </FilterField>
      </FilterBar>

      {!data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="space-y-4">
          {(f.type === "all" || f.type === "payslip") && (
            <Card className="overflow-hidden">
              <CardHeader title={`Bulletins (${data.payslips.length})`} />
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {data.payslips.length === 0 && <li className="px-5 py-4 text-slate-500">Aucun bulletin validé.</li>}
                {data.payslips.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                    <span className="flex items-center gap-2">
                      <StructureBadge value={s.employee.structure} />
                      {who(s.employee)}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="first-letter:uppercase">{monthLabel(s.period.month)}</span>
                      {s.version > 1 && <Badge tone="info">v{s.version}</Badge>}
                      {s.status === "SUPERSEDED" && <Badge tone="neutral">remplacé</Badge>}
                      <span className="tabular-nums text-slate-600">net {fmtMoney(s.net)}</span>
                      <Button size="sm" variant="ghost" onClick={() => download(s)}>
                        <Download className="h-4 w-4" /> PDF
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(f.type === "all" || f.type === "contract") && (
            <Card className="overflow-hidden">
              <CardHeader title={`Contrats et avenants (${data.contracts.length})`} />
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {data.contracts.length === 0 && <li className="px-5 py-4 text-slate-500">Aucun contrat.</li>}
                {data.contracts.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                    <span className="flex items-center gap-2">
                      <StructureBadge value={c.employee.structure} />
                      {who(c.employee)}
                    </span>
                    <span className="text-slate-600">
                      {CONTRACT_TYPE_LABELS[c.type]}
                      {c.isAmendment && " (avenant)"} · {d(c.startDate)} → {d(c.endDate)} · {fmtMoney(c.baseSalary)} FCFA
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(f.type === "all" || f.type === "document") && (
            <Card className="overflow-hidden">
              <CardHeader title={`Pièces jointes (${data.documents.length})`} />
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {data.documents.length === 0 && <li className="px-5 py-4 text-slate-500">Aucune pièce jointe.</li>}
                {data.documents.map((doc) => (
                  <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                    <span className="flex items-center gap-2">
                      <StructureBadge value={doc.employee.structure} />
                      {who(doc.employee)}
                    </span>
                    <a href={`/api/payroll/documents/${doc.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-slate-600 hover:text-brand-700">
                      <FileText className="h-4 w-4" /> {doc.name} · {d(doc.createdAt)}
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
