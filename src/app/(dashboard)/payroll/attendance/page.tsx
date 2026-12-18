"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { History, Lock, Wand2 } from "lucide-react";
import type { PayrollDayCode, PayrollPeriodStatus } from "@prisma/client";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { EmployerSelect, MonthStepper } from "@/components/payroll/Pickers";
import { PeriodStatusBadge } from "@/components/payroll/status";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { useUrlFilters } from "@/lib/use-url-filters";
import { DAY_CODES, DAY_CODE_ORDER, currentMonthKey, monthLabel } from "@/lib/payroll/labels";
import { cn } from "@/lib/utils";

type Cell = { code: PayrollDayCode; overtimeMinutes: number; source: "PREFILL" | "MANUAL"; note: string | null };
type Summary = { calendarDays: number; workingDays: number; missingDays: number; counts: Partial<Record<PayrollDayCode, number>>; unpaidDays: number; effectiveDays: number; overtimeMinutes: number };
type Row = { id: string; name: string; payrollMatricule: string; department: string | null; clocksIn: boolean; hireDate: string | null; exitDate: string | null; cells: Record<string, Cell>; summary: Summary | null };
type Grid = {
  month: string;
  today: string;
  days: { key: string; weekday: number; holiday: boolean; weekend: boolean }[];
  employees: Row[];
  period: { id: string; status: PayrollPeriodStatus } | null;
  canEdit: boolean;
};

const WEEKDAY = ["D", "L", "M", "M", "J", "V", "S"];

export default function PayrollAttendancePage() {
  return (
    <Suspense fallback={null}>
      <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>
    </Suspense>
  );
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [filters, setFilters] = useUrlFilters({ structure: (me.employers[0]?.structure ?? "") as string, month: currentMonthKey() });
  const [grid, setGrid] = useState<Grid | null>(null);
  const [busy, setBusy] = useState(false);
  const [brush, setBrush] = useState<PayrollDayCode | "">("");
  const [editing, setEditing] = useState<{ row: Row; day: string } | null>(null);
  const [historyFor, setHistoryFor] = useState<Row | null>(null);

  const load = useCallback(async () => {
    if (!filters.structure) return;
    try {
      setGrid(await api<Grid>(`/api/payroll/attendance?structure=${filters.structure}&month=${filters.month}`));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [filters.structure, filters.month, toast]);
  useEffect(() => {
    setGrid(null);
    void load();
  }, [load]);

  const save = async (cells: { employeeId: string; date: string; code: PayrollDayCode; overtimeMinutes?: number; note?: string | null }[]) => {
    try {
      await api("/api/payroll/attendance", { method: "PUT", json: { cells } });
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const prefill = async () => {
    const ok = await confirm({
      title: "Pré-remplir le mois ?",
      message: "Les cases sont remplies depuis les pointages WhatsApp, les autorisations, les missions et les jours fériés. Les cases que vous avez déjà saisies à la main ne sont pas modifiées.",
      confirmLabel: "Pré-remplir",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api<{ created: number; updated: number }>("/api/payroll/attendance", { method: "POST", json: { structure: filters.structure, month: filters.month } });
      toast.success(`${r.created} case(s) remplie(s), ${r.updated} mise(s) à jour.`);
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onCell = (row: Row, day: string) => {
    if (!grid?.canEdit) return;
    if (brush) void save([{ employeeId: row.id, date: day, code: brush }]);
    else setEditing({ row, day });
  };

  const totals = useMemo(() => {
    const t = { unpaid: 0, overtime: 0, missing: 0 };
    for (const r of grid?.employees ?? []) {
      t.unpaid += r.summary?.unpaidDays ?? 0;
      t.overtime += r.summary?.overtimeMinutes ?? 0;
      t.missing += r.summary?.missingDays ?? 0;
    }
    return t;
  }, [grid]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Présences paie"
        description="Grille du mois par salarié. Pré-remplissez depuis les pointages, puis corrigez case par case : chaque correction est tracée."
        actions={
          grid?.canEdit && (
            <Button onClick={prefill} disabled={busy}>
              <Wand2 className="h-4 w-4" />
              {busy ? "Pré-remplissage…" : "Pré-remplir le mois"}
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        {me.employers.length > 1 && <EmployerSelect me={me} value={filters.structure} onChange={(structure) => setFilters({ structure })} className="w-auto" />}
        <MonthStepper value={filters.month} onChange={(month) => setFilters({ month })} />
        {grid?.period && (
          <Link href={`/payroll/periods/${grid.period.id}`} className="flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900">
            Paie : <PeriodStatusBadge status={grid.period.status} />
          </Link>
        )}
        {grid && !grid.canEdit && (
          <span className="flex items-center gap-1.5 text-sm text-slate-500">
            <Lock className="h-4 w-4" /> Lecture seule {grid.period && grid.period.status !== "PREPARATION" ? "(paie soumise : à rouvrir pour corriger)" : ""}
          </span>
        )}
      </div>

      {grid?.canEdit && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-slate-500">Saisie rapide :</span>
          <button type="button" onClick={() => setBrush("")} className={cn("rounded-md border px-2 py-1", brush === "" ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 bg-white")}>
            Détail (clic = fenêtre)
          </button>
          {DAY_CODE_ORDER.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setBrush(c)}
              title={DAY_CODES[c].label}
              className={cn("rounded-md border px-2 py-1 font-medium", DAY_CODES[c].className, brush === c ? "border-brand-500 ring-2 ring-brand-500/30" : "border-transparent")}
            >
              {DAY_CODES[c].short} <span className="font-normal">{DAY_CODES[c].label}</span>
            </button>
          ))}
        </div>
      )}

      {!grid ? (
        <Skeleton className="h-80 w-full" />
      ) : grid.employees.length === 0 ? (
        <Card>
          <EmptyState title="Aucun salarié payé ce mois" description="Ouvrez d'abord les dossiers paie (Dossiers salariés) avec un contrat couvrant ce mois." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 min-w-[200px] border-b border-slate-200 bg-white px-3 py-2 text-left font-semibold text-slate-700">Salarié</th>
                  {grid.days.map((d) => (
                    <th key={d.key} className={cn("w-8 min-w-8 border-b border-slate-200 px-0 py-1 text-center font-medium", d.weekend || d.holiday ? "bg-slate-50 text-slate-400" : "text-slate-600", d.key === grid.today && "text-brand-700")}>
                      <div>{WEEKDAY[d.weekday]}</div>
                      <div>{Number(d.key.slice(8))}</div>
                    </th>
                  ))}
                  <th className="border-b border-l border-slate-200 bg-white px-2 py-2 text-right font-semibold text-slate-700" title="Jours effectifs (calendrier)">
                    Eff.
                  </th>
                  <th className="border-b border-slate-200 bg-white px-2 py-2 text-right font-semibold text-slate-700" title="Jours ouvrés non payés">
                    Non payés
                  </th>
                  <th className="border-b border-slate-200 bg-white px-2 py-2 text-right font-semibold text-slate-700">H. sup</th>
                  <th className="border-b border-slate-200 bg-white" />
                </tr>
              </thead>
              <tbody>
                {grid.employees.map((r) => (
                  <tr key={r.id} className="group">
                    <td className="sticky left-0 z-10 border-b border-slate-100 bg-white px-3 py-1.5 group-hover:bg-slate-50">
                      <Link href={`/payroll/employees/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                        {r.name}
                      </Link>
                      <div className="text-[11px] text-slate-500">
                        {r.payrollMatricule}
                        {!r.clocksIn && " · sans pointage"}
                      </div>
                    </td>
                    {grid.days.map((d) => {
                      const c = r.cells[d.key];
                      const out = (r.hireDate && d.key < r.hireDate) || (r.exitDate && d.key > r.exitDate);
                      const meta = c ? DAY_CODES[c.code] : null;
                      return (
                        <td key={d.key} className={cn("border-b border-slate-100 p-0.5 text-center", (d.weekend || d.holiday) && "bg-slate-50/60")}>
                          {out ? (
                            <span className="block h-7 leading-7 text-slate-300">·</span>
                          ) : (
                            <button
                              type="button"
                              disabled={!grid.canEdit}
                              onClick={() => onCell(r, d.key)}
                              title={[meta?.label ?? "Non saisi (compté présent)", c?.overtimeMinutes ? `+${(c.overtimeMinutes / 60).toFixed(1)} h sup` : "", c?.note ?? "", c?.source === "MANUAL" ? "Saisi à la main" : c ? "Pré-rempli" : ""].filter(Boolean).join(" · ")}
                              className={cn(
                                "relative block h-7 w-7 rounded-md text-[11px] font-semibold transition",
                                meta ? meta.className : "border border-dashed border-slate-200 text-slate-300",
                                grid.canEdit && "hover:ring-2 hover:ring-brand-400",
                                c?.source === "MANUAL" && "underline decoration-2 underline-offset-2"
                              )}
                            >
                              {meta?.short ?? ""}
                              {c?.overtimeMinutes ? <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-orange-500" /> : null}
                              {c?.note && <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-sky-500" />}
                            </button>
                          )}
                        </td>
                      );
                    })}
                    <td className="border-b border-l border-slate-100 px-2 text-right font-semibold tabular-nums">{r.summary?.effectiveDays ?? "–"}</td>
                    <td className={cn("border-b border-slate-100 px-2 text-right tabular-nums", r.summary?.unpaidDays ? "font-semibold text-red-700" : "text-slate-400")}>{r.summary?.unpaidDays ?? "–"}</td>
                    <td className="border-b border-slate-100 px-2 text-right tabular-nums">{r.summary?.overtimeMinutes ? `${(r.summary.overtimeMinutes / 60).toFixed(1)} h` : "–"}</td>
                    <td className="border-b border-slate-100 px-1">
                      <Button size="icon-sm" variant="ghost" onClick={() => setHistoryFor(r)} aria-label={`Corrections de ${r.name}`}>
                        <History className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>
              Total non payés : <strong className="text-slate-800">{totals.unpaid} j</strong>
            </span>
            <span>
              Heures sup : <strong className="text-slate-800">{(totals.overtime / 60).toFixed(1)} h</strong>
            </span>
            {totals.missing > 0 && <span className="text-amber-700">{totals.missing} jour(s) ouvré(s) non saisi(s), comptés présents</span>}
            <span>Souligné = saisi à la main · point orange = heures sup · point bleu = note</span>
          </div>
        </Card>
      )}

      {editing && grid && (
        <CellModal
          row={editing.row}
          day={editing.day}
          onClose={() => setEditing(null)}
          onSave={async (cell) => {
            await save([{ employeeId: editing.row.id, date: editing.day, ...cell }]);
            setEditing(null);
          }}
        />
      )}
      {historyFor && <HistoryModal row={historyFor} month={filters.month} onClose={() => setHistoryFor(null)} />}
    </div>
  );
}

function CellModal({ row, day, onClose, onSave }: { row: Row; day: string; onClose: () => void; onSave: (c: { code: PayrollDayCode; overtimeMinutes: number; note: string | null }) => Promise<void> }) {
  const c = row.cells[day];
  const [code, setCode] = useState<PayrollDayCode>(c?.code ?? "PRESENT");
  const [hours, setHours] = useState(c?.overtimeMinutes ? String(c.overtimeMinutes / 60) : "");
  const [note, setNote] = useState(c?.note ?? "");
  const [saving, setSaving] = useState(false);
  const label = new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return (
    <Modal
      open
      onClose={onClose}
      title={row.name}
      description={label}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              await onSave({ code, overtimeMinutes: Math.round(Number(hours || 0) * 60), note: note.trim() || null });
              setSaving(false);
            }}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {c && <p className="text-xs text-slate-500">{c.source === "MANUAL" ? "Saisi à la main." : "Pré-rempli depuis le pointage : votre saisie le remplacera et ne sera plus écrasée."}</p>}
        <Field label="Situation du jour">
          {(id) => (
            <Select id={id} value={code} onChange={(e) => setCode(e.target.value as PayrollDayCode)}>
              {DAY_CODE_ORDER.map((k) => (
                <option key={k} value={k}>
                  {DAY_CODES[k].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Heures supplémentaires validées" hint="En heures, par exemple 1.5">
          {(id) => <Input id={id} type="number" min={0} max={24} step={0.25} value={hours} onChange={(e) => setHours(e.target.value)} />}
        </Field>
        <Field label="Note" hint="Motif de la correction, justificatif…">
          {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />}
        </Field>
      </div>
    </Modal>
  );
}

type Log = { id: string; action: string; entityId: string; createdAt: string; before: { code?: string } | null; after: { code?: string; overtimeMinutes?: number; note?: string | null } | null; actor: { name: string } | null };

function HistoryModal({ row, month, onClose }: { row: Row; month: string; onClose: () => void }) {
  const [logs, setLogs] = useState<Log[] | null>(null);
  useEffect(() => {
    api<{ data: Log[] }>(`/api/payroll/attendance/history?employeeId=${row.id}&month=${month}`)
      .then((r) => setLogs(r.data))
      .catch(() => setLogs([]));
  }, [row.id, month]);
  const lbl = (c?: string) => (c && c in DAY_CODES ? DAY_CODES[c as PayrollDayCode].label : "—");
  return (
    <Modal open onClose={onClose} title={`Corrections · ${row.name}`} description={monthLabel(month)} size="lg">
      {!logs ? (
        <Skeleton className="h-32 w-full" />
      ) : logs.length === 0 ? (
        <p className="text-sm text-slate-500">Aucune correction manuelle ce mois.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {logs.map((l) => (
            <li key={l.id} className="flex justify-between gap-3 border-b border-slate-100 pb-2">
              <span>
                <strong>{l.entityId.split(":")[1]?.split("-").reverse().join("/")}</strong> : {lbl(l.before?.code)} → {lbl(l.after?.code)}
                {l.after?.overtimeMinutes ? ` · ${(l.after.overtimeMinutes / 60).toFixed(1)} h sup` : ""}
                {l.after?.note && <span className="block text-xs text-slate-500">{l.after.note}</span>}
              </span>
              <span className="shrink-0 text-xs text-slate-500">
                {l.actor?.name ?? "—"} · {new Date(l.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
