"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, FileText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Field, Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { api, errorMessage } from "@/components/payroll/use-payroll";
import { downloadBlob } from "@/lib/documents/download";
import { fmtMoney, monthLabel } from "@/lib/payroll/labels";
import { formatAccount, groupLines, reference, type TransferLayout, type TransferLine } from "@/lib/payroll/transfer-order";

type Preview = {
  lines: (TransferLine & { warnings: string[] })[];
  excluded: { name: string; reason: string }[];
  blockers: string[];
  layout: TransferLayout;
  refPrefix: string;
  last: { year: number | null; number: number };
};

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** Édition de l'ordre de virement Word d'un mois de paie. */
export function TransferOrderModal({ periodId, month, structure, onClose }: { periodId: string; month: string; structure: string; onClose: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<Preview | null>(null);
  const [date, setDate] = useState(today);
  /** Vide : numéro proposé d'après le dernier ordre de l'année. */
  const [number, setNumber] = useState("");
  /** null : présentation habituelle de la société. */
  const [choice, setChoice] = useState<boolean | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Preview>(`/api/payroll/periods/${periodId}/transfer-order`)
      .then(setData)
      .catch((e) => {
        toast.error(errorMessage(e));
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodId]);

  const perBank = choice ?? data?.layout !== "LISTE";
  const lines = useMemo(() => data?.lines.filter((l) => !skipped.has(l.employeeId)) ?? [], [data, skipped]);
  const groups = useMemo(() => (lines.length ? groupLines(lines, perBank) : []), [lines, perBank]);
  const year = Number(date.slice(0, 4));
  const suggested = data?.last.year === year ? data.last.number + 1 : 1;
  const start = number ? Number(number) : suggested;
  const blocked = !data || data.blockers.length > 0;

  const generate = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/periods/${periodId}/transfer-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, number: start, perBank, employeeIds: lines.map((l) => l.employeeId) }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || `Erreur ${res.status}`);
      downloadBlob(await res.blob(), `ordre-virement-${structure.toLowerCase()}-${month}.docx`);
      toast.success(groups.length > 1 ? `${groups.length} ordres de virement téléchargés.` : "Ordre de virement téléchargé.");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Ordre de virement des salaires"
      description={`${structure} · ${monthLabel(month)}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button onClick={generate} disabled={busy || blocked || lines.length === 0 || !date || !(start >= 1)}>
            <FileText className="h-4 w-4" /> Télécharger en Word
          </Button>
        </>
      }
    >
      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-4 text-sm text-slate-600">
          {data.blockers.map((b) => (
            <p key={b} className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {b}{" "}
                {b.startsWith("À compléter") && (
                  <Link href="/payroll/settings?onglet=employeurs" className="font-semibold underline">
                    Ouvrir les paramètres
                  </Link>
                )}
              </span>
            </p>
          ))}
          {data.excluded.length > 0 && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
              <p className="font-medium text-slate-900">Absents de l&apos;ordre ({data.excluded.length})</p>
              <ul className="mt-1">
                {data.excluded.map((x) => (
                  <li key={x.name}>
                    {x.name} : {x.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date de la lettre">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
            <Field label="Numéro" hint={groups.length > 0 ? `Réf. ${reference(data.refPrefix, start, year)}${groups.length > 1 ? " et suivants" : ""}` : undefined}>
              {(id) => <Input id={id} type="number" min={1} value={number} placeholder={String(suggested)} onChange={(e) => setNumber(e.target.value)} />}
            </Field>
            <Field label="Présentation">
              {(id) => (
                <Select id={id} value={perBank ? "bank" : "all"} onChange={(e) => setChoice(e.target.value === "bank")}>
                  <option value="bank">Un ordre par banque</option>
                  <option value="all">Un seul ordre</option>
                </Select>
              )}
            </Field>
          </div>
          {data.lines.length === 0 && <p>Aucun salarié à payer par virement.</p>}
          {data.lines.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {data.lines.map((l) => (
                <li key={l.employeeId}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={!skipped.has(l.employeeId)}
                      onChange={(e) =>
                        setSkipped((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.delete(l.employeeId);
                          else next.add(l.employeeId);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-slate-900">{l.name}</span>
                      <span className="block text-xs text-slate-500">
                        {l.bankName} · {formatAccount(l.account)}
                      </span>
                      {l.warnings.map((w) => (
                        <Badge key={w} tone="warning">
                          {w}
                        </Badge>
                      ))}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900">{fmtMoney(l.net)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {groups.length > 0 && (
            <ul className="space-y-1">
              {groups.map((g, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {groups.length > 1 ? `Ordre ${i + 1}` : "Ordre"} · {g.bank ?? "toutes banques"} · {g.lines.length} salarié(s)
                  </span>
                  <strong className="tabular-nums text-slate-900">{fmtMoney(g.total)} FCFA</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
