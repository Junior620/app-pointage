"use client";

import { useCallback, useEffect, useState } from "react";
import type { PayrollRole } from "@prisma/client";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Field";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Table, THead, Th, Tr, Td, TableSkeletonRows } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toaster";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { api, errorMessage, resetPayrollMe, type PayrollMe } from "@/components/payroll/use-payroll";
import { PAYROLL_ROLE_LABELS } from "@/lib/payroll/labels";
import { roleLabel } from "@/lib/navigation";

type User = { id: string; name: string; email: string; role: string; payrollAccesses: { structure: string; role: PayrollRole }[] };

const ROLE_HELP: Record<PayrollRole, string> = {
  GESTIONNAIRE: "Saisit dossiers, présences et variables ; calcule ; contrôle RH ; clôture.",
  ADMIN_FONCTIONNEL: "Comme la gestionnaire, plus les paramètres (rubriques, taux, employeur) et la réouverture.",
  DAF: "Vérifie et valide la paie, valide les taux ; clôture.",
  DG: "Consulte la paie et les états consolidés ; peut rouvrir une paie avec un motif.",
  LECTURE: "Consulte sans rien modifier.",
};

export default function PayrollAccessPage() {
  return <PayrollGuard adminPage>{(me) => <Content me={me} />}</PayrollGuard>;
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [users, setUsers] = useState<User[] | null>(null);
  const structures = me.structures;

  const load = useCallback(() => {
    api<{ data: User[] }>("/api/payroll/access")
      .then((r) => setUsers(r.data))
      .catch((e) => toast.error(errorMessage(e)));
  }, [toast]);
  useEffect(load, [load]);

  const change = async (userId: string, structure: string, role: string) => {
    try {
      await api("/api/payroll/access", { method: "PUT", json: { userId, structure, role: role || null } });
      resetPayrollMe();
      toast.success("Accès mis à jour.");
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accès paie"
        description="Un profil paie par société. Sans profil, un compte ne voit aucun salaire, y compris un administrateur. Chaque changement est journalisé."
      />
      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <Th>Utilisateur</Th>
              {structures.map((s) => (
                <Th key={s}>
                  <StructureBadge value={s} />
                </Th>
              ))}
            </tr>
          </THead>
          <tbody>
            {!users ? (
              <TableSkeletonRows cols={1 + structures.length} />
            ) : (
              users.map((u) => (
                <Tr key={u.id}>
                  <Td>
                    <p className="font-medium text-slate-900">{u.name}</p>
                    <p className="text-xs text-slate-500">
                      {u.email} · {roleLabel(u.role)}
                    </p>
                  </Td>
                  {structures.map((s) => (
                    <Td key={s}>
                      <Select value={u.payrollAccesses.find((a) => a.structure === s)?.role ?? ""} onChange={(e) => change(u.id, s, e.target.value)} aria-label={`Profil paie de ${u.name} pour ${s}`} className="min-w-[190px]">
                        <option value="">Aucun accès</option>
                        {(Object.keys(PAYROLL_ROLE_LABELS) as PayrollRole[]).map((r) => (
                          <option key={r} value={r}>
                            {PAYROLL_ROLE_LABELS[r]}
                          </option>
                        ))}
                      </Select>
                    </Td>
                  ))}
                </Tr>
              ))
            )}
          </tbody>
        </Table>
      </Card>
      <Card className="p-5">
        <h3 className="mb-2 text-sm font-semibold text-slate-900">Les profils</h3>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {(Object.keys(ROLE_HELP) as PayrollRole[]).map((r) => (
            <div key={r}>
              <dt className="font-medium">{PAYROLL_ROLE_LABELS[r]}</dt>
              <dd className="text-slate-600">{ROLE_HELP[r]}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-500">Pour un compte qui ne doit voir que la paie (DAF, comptable), créez-le dans Utilisateurs avec le rôle « DAF / Comptabilité ».</p>
      </Card>
    </div>
  );
}
