"use client";

import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { usePayrollMe, type PayrollMe } from "./use-payroll";

/** Affiche la page seulement si l'espace Paie est activé et que l'utilisateur y a un profil. */
export function PayrollGuard({ children, adminPage = false }: { children: (me: PayrollMe) => ReactNode; adminPage?: boolean }) {
  const { me, loading } = usePayrollMe();
  if (loading) return <Skeleton className="h-64 w-full" />;
  const allowed = me?.enabled && (adminPage ? me.isAdmin : Object.keys(me.access).length > 0);
  if (!me || !allowed) {
    return (
      <Card>
        <EmptyState
          icon={Lock}
          title={!me?.enabled ? "Espace Paie non activé" : "Pas d'accès à la paie"}
          description={
            !me?.enabled
              ? "La paie n'est pas activée pour cette entreprise."
              : adminPage
                ? "Réservé aux administrateurs de l'application."
                : "Aucun profil paie n'est attribué à votre compte. Demandez-le à un administrateur (Paie › Accès paie)."
          }
        />
      </Card>
    );
  }
  return <>{children(me)}</>;
}
