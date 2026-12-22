"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calculator, Plus } from "lucide-react";
import type { PayrollPeriodStatus } from "@prisma/client";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Table, THead, Th, Tr, Td, TableSkeletonRows, TableMessageRow } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { EmployerSelect, MonthStepper } from "@/components/payroll/Pickers";
import { PeriodStatusBadge } from "@/components/payroll/status";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { currentMonthKey, fmtMoney, monthLabel } from "@/lib/payroll/labels";
import { structuresWith } from "@/lib/payroll/rights";

type Period = {
  id: string;
  month: string;
  status: PayrollPeriodStatus;
  employer: { structure: string; legalName: string };
  count: number;
  gross: number;
  net: number;
  employerCost: number;
  computedAt: string | null;
};

export default function PayrollPeriodsPage() {
  return (
    <Suspense fallback={null}>
      <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>
    </Suspense>
  );
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const router = useRouter();
  const [rows, setRows] = useState<Period[] | null>(null);
  const editable = structuresWith(me.access, "edit");
  const [structure, setStructure] = useState<string>(editable[0] ?? "");
  const [month, setMonth] = useState(currentMonthKey());
  const [opening, setOpening] = useState(false);

  const load = useCallback(() => {
    api<{ data: Period[] }>("/api/payroll/periods")
      .then((r) => setRows(r.data))
      .catch((e) => toast.error(errorMessage(e)));
  }, [toast]);
  useEffect(load, [load]);

  const open = async () => {
    setOpening(true);
    try {
      const r = await api<{ data: { id: string } }>("/api/payroll/periods", { method: "POST", json: { structure, month } });
      router.push(`/payroll/periods/${r.data.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
      setOpening(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Paie du mois" description="Un mois de paie par société : calcul des bulletins, éléments variables, puis circuit Contrôle RH → validation DAF → clôture." />

      {editable.length > 0 && (
        <Card className="flex flex-wrap items-end gap-3 p-4">
          {editable.length > 1 && (
            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700">Société</p>
              <EmployerSelect me={{ ...me, employers: me.employers.filter((e) => editable.includes(e.structure)) }} value={structure} onChange={setStructure} className="w-auto" />
            </div>
          )}
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">Mois</p>
            <MonthStepper value={month} onChange={setMonth} />
          </div>
          <Button onClick={open} disabled={opening || !structure}>
            <Plus className="h-4 w-4" /> Ouvrir ce mois
          </Button>
        </Card>
      )}

      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <Th>Mois</Th>
              <Th>Société</Th>
              <Th>Étape</Th>
              <Th align="right">Bulletins</Th>
              <Th align="right">Masse brute</Th>
              <Th align="right">Net à payer</Th>
              <Th align="right">Coût employeur</Th>
            </tr>
          </THead>
          <tbody>
            {!rows ? (
              <TableSkeletonRows cols={7} />
            ) : rows.length === 0 ? (
              <TableMessageRow cols={7}>
                <EmptyState icon={Calculator} title="Aucun mois de paie" description="Ouvrez le mois à payer ci-dessus." />
              </TableMessageRow>
            ) : (
              rows.map((p) => (
                <Tr key={p.id} className="cursor-pointer" onClick={() => router.push(`/payroll/periods/${p.id}`)}>
                  <Td>
                    <Link href={`/payroll/periods/${p.id}`} className="font-medium text-slate-900 first-letter:uppercase hover:text-brand-700">
                      {monthLabel(p.month)}
                    </Link>
                  </Td>
                  <Td>
                    <StructureBadge value={p.employer.structure} />
                  </Td>
                  <Td>
                    <PeriodStatusBadge status={p.status} />
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {p.count}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {p.count ? fmtMoney(p.gross) : "–"}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {p.count ? fmtMoney(p.net) : "–"}
                  </Td>
                  <Td align="right" className="font-medium tabular-nums">
                    {p.count ? fmtMoney(p.employerCost) : "–"}
                  </Td>
                </Tr>
              ))
            )}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
