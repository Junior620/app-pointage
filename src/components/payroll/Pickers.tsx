"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Select } from "@/components/ui/Field";
import { buttonClasses } from "@/components/ui/Button";
import { monthLabel, shiftMonth } from "@/lib/payroll/labels";
import type { PayrollMe } from "./use-payroll";

/** Choix de la société (employeur) parmi celles où l'utilisateur a un profil paie. */
export function EmployerSelect({
  me,
  value,
  onChange,
  allowAll = false,
  className,
}: {
  me: PayrollMe;
  value: string;
  onChange: (v: string) => void;
  allowAll?: boolean;
  className?: string;
}) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-label="Société">
      {allowAll && <option value="all">Consolidé (toutes les sociétés)</option>}
      {me.employers.map((e) => (
        <option key={e.structure} value={e.structure}>
          {e.legalName}
        </option>
      ))}
    </Select>
  );
}

export function MonthStepper({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={buttonClasses({ variant: "secondary", size: "icon" })} onClick={() => onChange(shiftMonth(value, -1))} aria-label="Mois précédent">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <input
        type="month"
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        aria-label={`Mois : ${monthLabel(value)}`}
      />
      <button type="button" className={buttonClasses({ variant: "secondary", size: "icon" })} onClick={() => onChange(shiftMonth(value, 1))} aria-label="Mois suivant">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
