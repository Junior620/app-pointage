"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Calculator, CheckCircle2, Download, Eye, FileText, Pencil, Plus, RotateCcw, ShieldAlert, Trash2 } from "lucide-react";
import type { PayrollPeriodStatus } from "@prisma/client";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { PeriodStatusBadge } from "@/components/payroll/status";
import { TransferOrderModal } from "@/components/payroll/TransferOrderModal";
import { PayslipTotals } from "@/components/payroll/PayslipTotals";
import { api, errorMessage } from "@/components/payroll/use-payroll";
import { downloadPayslips, type PayslipBatch, type PayslipDoc } from "@/lib/payroll/payslip-pdf";
import { PERIOD_STATUS_LABELS, PERIOD_STATUS_ORDER, acceptsPercent, currentStep, fmtMoney, monthLabel } from "@/lib/payroll/labels";
import type { PayLine } from "@/lib/payroll/engine";
import { cn } from "@/lib/utils";

type Slip = {
  id: string;
  employeeId: string;
  version: number;
  status: "DRAFT" | "FINAL" | "SUPERSEDED";
  correctsId: string | null;
  gross: number;
  taxable: number;
  cnpsBase: number;
  employeeDeductions: number;
  employerCharges: number;
  net: number;
  employerCost: number;
  payrollMatricule: string;
  effectiveDays: number | null;
  employee: { firstName: string; lastName: string };
};
type Variable = { id: string; employeeId: string; rubricId: string; amount: number | null; rate: number | null; quantity: number | null; source: "MANUAL" | "ATTENDANCE" | "LOAN"; note: string | null; rubric: { code: string; name: string; kind: string; calcMode: string }; employee: { firstName: string; lastName: string } };
type Rubric = { id: string; code: string; name: string; kind: string; calcMode: "AMOUNT" | "RATE" | "HOURS"; defaultRate: number | null };
type HistoryEntry = { status: PayrollPeriodStatus; action: string; byName: string; at: string; comment?: string | null; employeeName?: string };
type Detail = {
  period: { id: string; month: string; status: PayrollPeriodStatus; paymentDate: string | null; computedAt: string | null; history: HistoryEntry[] | null; employer: { structure: string; legalName: string } };
  payslips: Slip[];
  history: Omit<Slip, "payrollMatricule" | "effectiveDays">[];
  variables: Variable[];
  employees: { id: string; name: string; payrollMatricule?: string }[];
  rubrics: Rubric[];
  excluded: { id: string; name: string }[];
  actions: { key: string; label: string; needsComment: boolean; back: boolean }[];
  canEdit: boolean;
  canAmend: boolean;
  canTransfer: boolean;
  unvalidatedParameters: number;
};

const SOURCE_LABELS = { MANUAL: "Saisie", ATTENDANCE: "Présences", LOAN: "Prêt" } as const;

export default function PayrollPeriodPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PayrollGuard>{() => <Content id={id} />}</PayrollGuard>;
}

function Content({ id }: { id: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [data, setData] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [action, setAction] = useState<Detail["actions"][number] | null>(null);
  const [addVar, setAddVar] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [toEdit, setToEdit] = useState<Slip | null>(null);
  const [toDelete, setToDelete] = useState<Slip | null>(null);
  const [preview, setPreview] = useState<PayslipDoc | null>(null);

  const load = useCallback(() => {
    api<Detail>(`/api/payroll/periods/${id}`)
      .then(setData)
      .catch((e) => toast.error(errorMessage(e)));
  }, [id, toast]);
  useEffect(load, [load]);

  if (!data) return <Skeleton className="h-96 w-full" />;
  const { period: p } = data;
  const file = `${p.employer.structure.toLowerCase()}-${p.month}`;

  const compute = async () => {
    setBusy(true);
    try {
      const r = await api<{ count: number; warnings: string[]; unvalidated: string[] }>(`/api/payroll/periods/${id}`, { method: "POST", json: { action: "compute" } });
      setWarnings(r.warnings);
      toast.success(`${r.count} bulletin(s) calculé(s).`);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (a: Detail["actions"][number], comment?: string) => {
    if (!a.needsComment) {
      const ok = await confirm({ title: `${a.label} ?`, message: a.key === "verifyDaf" ? "Les bulletins deviennent définitifs." : a.key === "close" ? "La période ne pourra plus être modifiée (régularisation seulement, après réouverture justifiée)." : undefined, confirmLabel: a.label });
      if (!ok) return;
    }
    setBusy(true);
    try {
      if (a.key === "submit") {
        const r = await api<{ warnings: string[] }>(`/api/payroll/periods/${id}`, { method: "POST", json: { action: "compute" } });
        setWarnings(r.warnings);
      }
      await api(`/api/payroll/periods/${id}`, { method: "POST", json: { action: a.key, comment: comment ?? null } });
      toast.success(`${a.label} : fait.`);
      setAction(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const setPaymentDate = async (value: string) => {
    try {
      await api(`/api/payroll/periods/${id}`, { method: "POST", json: { action: "paymentDate", comment: value } });
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const fetchSlips = (ids?: string[]) => api<PayslipBatch>(`/api/payroll/payslips?periodId=${id}${ids ? `&ids=${ids.join(",")}` : ""}`);
  const downloadAll = async () => {
    setBusy(true);
    try {
      await downloadPayslips(await fetchSlips(), `bulletins-${file}.pdf`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const downloadOne = async (s: Slip) => {
    try {
      await downloadPayslips(await fetchSlips([s.id]), `bulletin-${s.payrollMatricule}-${p.month}.pdf`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const openPreview = async (s: Slip) => {
    try {
      const b = await fetchSlips([s.id]);
      setPreview(b.data[0] ?? null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const deleteSlip = async (s: Slip, reason: string) => {
    setBusy(true);
    try {
      await api(`/api/payroll/payslips/${s.id}`, { method: "DELETE", json: { reason: reason || null } });
      toast.success("Bulletin supprimé.");
      setToDelete(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const deletePeriod = async () => {
    const ok = await confirm({
      title: "Supprimer cette paie ?",
      message: `Tous les bulletins provisoires et les éléments variables de ${monthLabel(p.month)} (${p.employer.structure}) seront supprimés. Les dossiers, contrats et présences ne changent pas : vous pourrez rouvrir ce mois et recommencer.`,
      tone: "danger",
      confirmLabel: "Supprimer la paie",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api(`/api/payroll/periods/${id}`, { method: "DELETE" });
      toast.success("Paie supprimée.");
      router.push("/payroll/periods");
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };
  const restore = async (employeeId: string) => {
    setBusy(true);
    try {
      await api(`/api/payroll/periods/${id}`, { method: "POST", json: { action: "restore", employeeId } });
      await compute();
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };
  const deleteVar = async (v: Variable) => {
    if (!(await confirm({ title: "Supprimer cet élément ?", tone: "danger", confirmLabel: "Supprimer" }))) return;
    try {
      await api(`/api/payroll/variables/${v.id}`, { method: "DELETE" });
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const sum = (k: keyof Pick<Slip, "gross" | "employeeDeductions" | "net" | "employerCharges" | "employerCost">) => data.payslips.reduce((a, s) => a + s[k], 0);
  const stepIndex = PERIOD_STATUS_ORDER.indexOf(currentStep(p.status));
  const forward = data.actions.filter((a) => !a.back);
  const back = data.actions.filter((a) => a.back);
  const draft = data.payslips.some((s) => s.status === "DRAFT");
  const inReview = data.canAmend && !data.canEdit;
  const neverValidated = [...data.payslips, ...data.history].every((s) => s.status === "DRAFT");

  return (
    <div className="space-y-6">
      <Link href="/payroll/periods" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Paie du mois
      </Link>
      <PageHeader
        title={<span className="first-letter:uppercase">Paie de {monthLabel(p.month)}</span>}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StructureBadge value={p.employer.structure} /> {p.employer.legalName} <PeriodStatusBadge status={p.status} />
          </span>
        }
        actions={
          <>
            {data.canEdit && (
              <Button variant="secondary" onClick={compute} disabled={busy}>
                <Calculator className="h-4 w-4" /> {p.computedAt ? "Recalculer" : "Calculer les bulletins"}
              </Button>
            )}
            {data.payslips.length > 0 && (
              <Button variant="secondary" onClick={downloadAll} disabled={busy}>
                <Download className="h-4 w-4" /> Tous les bulletins (PDF)
              </Button>
            )}
            {data.canTransfer && data.payslips.length > 0 && (
              <Button variant="secondary" onClick={() => setTransfer(true)} disabled={busy}>
                <FileText className="h-4 w-4" /> Ordre de virement
              </Button>
            )}
            {data.canAmend && neverValidated && (
              <Button variant="danger" onClick={deletePeriod} disabled={busy}>
                <Trash2 className="h-4 w-4" /> Supprimer cette paie
              </Button>
            )}
          </>
        }
      />

      {data.unvalidatedParameters > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <p>
            Calcul fait avec {data.unvalidatedParameters} taux ou barème(s) encore « à valider ». Faites-les confirmer par la DAF avant de verser cette paie.{" "}
            <Link href="/payroll/settings?onglet=parametres" className="font-semibold underline">
              Paramètres
            </Link>
          </p>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> Points à vérifier
          </p>
          <ul className="mt-1 list-disc pl-6">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <Card>
        <CardBody className="space-y-4">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PERIOD_STATUS_ORDER.map((s, i) => (
              <li key={s} className={cn("rounded-xl border px-3 py-2 text-xs", i < stepIndex ? "border-emerald-200 bg-emerald-50 text-emerald-800" : i === stepIndex ? "border-brand-400 bg-brand-50 font-semibold text-brand-800" : "border-slate-200 text-slate-400")}>
                <span className="mr-1 tabular-nums">{i + 1}.</span>
                {PERIOD_STATUS_LABELS[s]}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            {forward.map((a) => (
              <Button key={a.key} onClick={() => runAction(a)} disabled={busy || (a.key !== "submit" && data.payslips.length === 0)}>
                <CheckCircle2 className="h-4 w-4" /> {a.label}
              </Button>
            ))}
            {back.map((a) => (
              <Button key={a.key} variant={a.key === "reopen" ? "warning" : "secondary"} onClick={() => (a.needsComment ? setAction(a) : runAction(a))} disabled={busy}>
                <RotateCcw className="h-4 w-4" /> {a.label}
              </Button>
            ))}
            {data.actions.length === 0 && <p className="text-sm text-slate-500">Aucune action pour votre profil à cette étape.</p>}
            <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
              Date de paiement
              <Input type="date" className="w-auto" defaultValue={p.paymentDate?.slice(0, 10) ?? ""} disabled={!data.canEdit} onBlur={(e) => e.target.value !== (p.paymentDate?.slice(0, 10) ?? "") && setPaymentDate(e.target.value)} />
            </label>
          </div>
          {(p.history?.length ?? 0) > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-600">Historique du circuit ({p.history!.length})</summary>
              <ul className="mt-2 space-y-1">
                {[...p.history!].reverse().map((h, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-1">
                    <span>
                      {h.action === "removePayslip" ? (
                        <>Bulletin supprimé : <strong>{h.employeeName}</strong></>
                      ) : h.action === "restoreEmployee" ? (
                        <>Remis dans la paie : <strong>{h.employeeName}</strong></>
                      ) : (
                        <>→ <strong>{PERIOD_STATUS_LABELS[h.status]}</strong></>
                      )}
                      {h.comment && <span className="text-slate-600"> · « {h.comment} »</span>}
                    </span>
                    <span className="text-xs text-slate-500">
                      {h.byName} · {new Date(h.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </CardBody>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {(
          [
            ["Masse brute", sum("gross")],
            ["Retenues salariales", sum("employeeDeductions")],
            ["Net à payer", sum("net")],
            ["Charges patronales", sum("employerCharges")],
            ["Coût employeur", sum("employerCost")],
          ] as const
        ).map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">{l}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{fmtMoney(v)}</p>
            <p className="text-xs text-slate-400">FCFA</p>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <CardHeader title={`Bulletins (${data.payslips.length})`} description={
            inReview
              ? "Vous pouvez encore modifier ou supprimer un bulletin : la paie revient alors en préparation et refait le circuit."
              : data.canEdit
                ? draft
                  ? "Bulletins provisoires : ils deviennent définitifs à la validation DAF."
                  : undefined
                : stepIndex >= PERIOD_STATUS_ORDER.indexOf("VALIDEE")
                  ? "Paie validée : pour modifier ou supprimer un bulletin, il faut d'abord la rouvrir avec un motif."
                  : undefined
          } />
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2">Salarié</th>
                <th className="px-2 py-2 text-right">Jours</th>
                <th className="px-2 py-2 text-right">Brut</th>
                <th className="px-2 py-2 text-right">Imposable</th>
                <th className="px-2 py-2 text-right">Retenues</th>
                <th className="px-2 py-2 text-right">Net à payer</th>
                <th className="px-2 py-2 text-right">Coût employeur</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {data.payslips.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    {data.canEdit ? "Cliquez sur « Calculer les bulletins »." : "Aucun bulletin calculé."}
                  </td>
                </tr>
              ) : (
                data.payslips.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-2">
                      <Link href={`/payroll/employees/${s.employeeId}`} className="font-medium text-slate-900 hover:text-brand-700">
                        {s.employee.lastName} {s.employee.firstName}
                      </Link>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500">
                        {s.payrollMatricule}
                        {s.status === "DRAFT" && <Badge tone="warning">provisoire</Badge>}
                        {s.correctsId && <Badge tone="info">régularisation v{s.version}</Badge>}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{s.effectiveDays ?? "–"}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(s.gross)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(s.taxable)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(s.employeeDeductions)}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{fmtMoney(s.net)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(s.employerCost)}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      <Button size="icon-sm" variant="ghost" onClick={() => openPreview(s)} aria-label="Détail du calcul">
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button size="icon-sm" variant="ghost" onClick={() => downloadOne(s)} aria-label="Bulletin PDF">
                        <Download className="h-4 w-4" />
                      </Button>
                      {data.canAmend && (
                        <Button size="icon-sm" variant="ghost" onClick={() => setToEdit(s)} aria-label="Modifier le bulletin" title="Modifier le bulletin">
                          <Pencil className="h-4 w-4 text-brand-700" />
                        </Button>
                      )}
                      {data.canAmend && (
                        <Button size="icon-sm" variant="ghost" onClick={() => setToDelete(s)} aria-label="Supprimer le bulletin" title="Supprimer le bulletin">
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {data.excluded.length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            <p className="font-medium text-slate-700">Retirés de cette paie (bulletin supprimé)</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {data.excluded.map((x) => (
                <li key={x.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1 pl-3 pr-1">
                  {x.name}
                  {data.canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => restore(x.id)} disabled={busy}>
                      <RotateCcw className="h-3.5 w-3.5" /> Remettre
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Éléments variables du mois"
          description="Primes, retenues et heures du mois. Les heures sup viennent des présences paie, les retenues de prêt des dossiers."
          actions={
            data.canEdit && (
              <Button size="sm" variant="secondary" onClick={() => setAddVar(true)}>
                <Plus className="h-4 w-4" /> Ajouter
              </Button>
            )
          }
        />
        <CardBody>
          {data.variables.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun élément variable.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.variables.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span>
                    <strong>
                      {v.employee.lastName} {v.employee.firstName}
                    </strong>{" "}
                    · {v.rubric.name}
                    {v.note && <span className="text-slate-500"> · {v.note}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{v.quantity != null ? `${v.quantity} h` : v.rate != null ? `${v.rate} %` : fmtMoney(Math.abs(v.amount ?? 0))}</span>
                    <Badge tone="neutral">{SOURCE_LABELS[v.source]}</Badge>
                    {data.canEdit && v.source === "MANUAL" && (
                      <Button size="icon-sm" variant="ghost" onClick={() => deleteVar(v)} aria-label="Supprimer">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {data.history.length > 0 && (
        <Card>
          <CardHeader title="Versions précédentes" description="Bulletins remplacés par une régularisation (conservés)." />
          <CardBody>
            <ul className="space-y-1 text-sm text-slate-600">
              {data.history.map((s) => (
                <li key={s.id}>
                  {s.employee.lastName} {s.employee.firstName} · v{s.version} · net {fmtMoney(s.net)} · {s.status === "SUPERSEDED" ? "remplacé" : s.status === "DRAFT" ? "provisoire" : "définitif"}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      {action && <CommentModal action={action} busy={busy} onClose={() => setAction(null)} onConfirm={(c) => runAction(action, c)} />}
      {toDelete && (
        <DeleteSlipModal
          slip={toDelete}
          month={p.month}
          issued={toDelete.status !== "DRAFT" || !!toDelete.correctsId}
          inReview={inReview}
          busy={busy}
          onClose={() => setToDelete(null)}
          onConfirm={(reason) => deleteSlip(toDelete, reason)}
        />
      )}
      {toEdit && (
        <EditSlipModal
          slip={toEdit}
          month={p.month}
          variables={data.variables.filter((v) => v.employeeId === toEdit.employeeId)}
          rubrics={data.rubrics}
          inReview={inReview}
          onClose={() => setToEdit(null)}
          onSaved={(w) => {
            setToEdit(null);
            setWarnings(w);
            load();
          }}
        />
      )}
      {transfer && <TransferOrderModal periodId={id} month={p.month} structure={p.employer.structure} onClose={() => setTransfer(false)} />}
      {addVar && <VariableModal periodId={id} employees={data.employees} rubrics={data.rubrics} onClose={(r) => (setAddVar(false), r && load())} />}
      {preview && <PreviewModal slip={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function CommentModal({ action, busy, onClose, onConfirm }: { action: { key: string; label: string }; busy: boolean; onClose: () => void; onConfirm: (c: string) => void }) {
  const [comment, setComment] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title={action.label}
      description={action.key === "reopen" ? "La réouverture est journalisée. Les bulletins définitifs restent archivés ; les corrections produiront des bulletins de régularisation." : "La paie revient à la gestionnaire avec votre motif."}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="warning" disabled={busy || comment.trim().length < 5} onClick={() => onConfirm(comment.trim())}>
            {action.label}
          </Button>
        </>
      }
    >
      <Field label="Motif" required hint="Obligatoire (5 caractères au moins).">
        {(id) => <Textarea id={id} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />}
      </Field>
    </Modal>
  );
}

/** Correction d'un bulletin par la RH : on modifie ses éléments du mois, le calcul refait le reste. */
function EditSlipModal({
  slip,
  month,
  variables,
  rubrics,
  inReview,
  onClose,
  onSaved,
}: {
  slip: Slip;
  month: string;
  variables: Variable[];
  rubrics: Rubric[];
  inReview: boolean;
  onClose: () => void;
  onSaved: (warnings: string[]) => void;
}) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState(() =>
    variables
      .filter((v) => v.source === "MANUAL")
      .map((v) => ({ key: v.id, rubricId: v.rubricId, value: String(v.quantity ?? v.rate ?? v.amount ?? ""), percent: v.amount == null && v.rate != null, note: v.note ?? "" }))
  );
  const auto = variables.filter((v) => v.source !== "MANUAL");
  // Une rubrique désactivée depuis reste affichée sur la ligne qui l'utilise.
  const options = [
    ...rubrics.filter((r) => r.kind === "GAIN" || r.kind === "DEDUCTION"),
    ...variables.filter((v) => v.source === "MANUAL" && !rubrics.some((r) => r.id === v.rubricId)).map((v) => ({ id: v.rubricId, ...v.rubric })),
  ];
  const modeOf = (row: (typeof rows)[number]) => {
    const r = options.find((o) => o.id === row.rubricId);
    return row.percent && acceptsPercent(r) ? "RATE" : r?.calcMode;
  };
  const patch = (key: string, p: Partial<(typeof rows)[number]>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ warnings: string[] }>(`/api/payroll/payslips/${slip.id}`, {
        method: "PUT",
        json: {
          variables: rows.map((row) => {
            const n = Number(row.value);
            const mode = modeOf(row);
            return { rubricId: row.rubricId, amount: mode === "AMOUNT" ? Math.round(n) : null, rate: mode === "RATE" ? n : null, quantity: mode === "HOURS" ? n : null, note: row.note || null };
          }),
        },
      });
      toast.success("Bulletin modifié et recalculé.");
      onSaved(r.warnings);
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Modifier le bulletin"
      description={`${slip.employee.lastName} ${slip.employee.firstName} · ${monthLabel(month)}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button onClick={save} disabled={saving || rows.some((r) => !r.rubricId || !r.value || (modeOf(r) === "RATE" && Number(r.value) > 100))}>
            <Calculator className="h-4 w-4" /> Enregistrer et recalculer
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-slate-600">
        {inReview && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">Cette paie est déjà partie en validation : elle reviendra en préparation, à renvoyer ensuite au contrôle.</p>
        )}
        <div className="space-y-2">
          <p className="font-medium text-slate-900">Primes, retenues et heures de ce mois</p>
          {rows.length === 0 && <p>Aucun élément saisi pour ce salarié.</p>}
          {rows.map((r) => {
            const mode = modeOf(r);
            const choice = acceptsPercent(options.find((o) => o.id === r.rubricId));
            const unit = mode === "HOURS" ? "Heures" : mode === "RATE" ? "Taux (%)" : "Montant (FCFA)";
            return (
              <div key={r.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[1.5fr_12rem_1fr_auto]">
                <Select value={r.rubricId} onChange={(e) => patch(r.key, { rubricId: e.target.value })} aria-label="Rubrique" className="col-span-2 sm:col-span-1">
                  <option value="">Rubrique…</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.kind === "DEDUCTION" ? "Retenue · " : ""}
                      {o.name}
                    </option>
                  ))}
                </Select>
                <div className="col-span-2 flex gap-1 sm:col-span-1">
                  <Input type="number" step="any" min={0} max={mode === "RATE" ? 100 : undefined} value={r.value} onChange={(e) => patch(r.key, { value: e.target.value })} aria-label={unit} placeholder={choice ? "Valeur" : unit} />
                  {choice && (
                    <Select value={r.percent ? "RATE" : "AMOUNT"} onChange={(e) => patch(r.key, { percent: e.target.value === "RATE", value: "" })} aria-label="Montant ou pourcentage" title="Le pourcentage se calcule sur le salaire de base" className="w-24 shrink-0">
                      <option value="AMOUNT">FCFA</option>
                      <option value="RATE">%</option>
                    </Select>
                  )}
                </div>
                <Input value={r.note} onChange={(e) => patch(r.key, { note: e.target.value })} aria-label="Note" placeholder="Note" maxLength={300} />
                <Button size="icon-sm" variant="ghost" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))} aria-label="Retirer cette ligne">
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            );
          })}
          <Button size="sm" variant="secondary" onClick={() => setRows((all) => [...all, { key: crypto.randomUUID(), rubricId: "", value: "", percent: false, note: "" }])}>
            <Plus className="h-4 w-4" /> Ajouter une ligne
          </Button>
        </div>
        {auto.length > 0 && (
          <div>
            <p className="font-medium text-slate-900">Repris automatiquement</p>
            <ul className="mt-1 space-y-0.5">
              {auto.map((v) => (
                <li key={v.id}>
                  {v.rubric.name} · {v.quantity != null ? `${v.quantity} h` : `${fmtMoney(Math.abs(v.amount ?? 0))} FCFA`} ({SOURCE_LABELS[v.source]})
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="border-t border-slate-200 pt-3">
          Le salaire de base et les primes fixes se modifient dans le{" "}
          <Link href={`/payroll/employees/${slip.employeeId}`} className="font-semibold text-brand-700 underline">
            dossier du salarié
          </Link>
          , les absences et heures sup dans{" "}
          <Link href="/payroll/attendance" className="font-semibold text-brand-700 underline">
            Présences paie
          </Link>
          {inReview ? " (une fois la paie revenue en préparation)" : ""}. Revenez ensuite ici et cliquez sur « Enregistrer et recalculer ».
        </p>
      </div>
    </Modal>
  );
}

function DeleteSlipModal({ slip, month, issued, inReview, busy, onClose, onConfirm }: { slip: Slip; month: string; issued: boolean; inReview: boolean; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title="Supprimer ce bulletin ?"
      description={`${slip.employee.lastName} ${slip.employee.firstName} · ${monthLabel(month)}`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="danger" disabled={busy || (issued && reason.trim().length < 5)} onClick={() => onConfirm(reason.trim())}>
            <Trash2 className="h-4 w-4" /> Supprimer
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-slate-600">
        <p>
          Le salarié est retiré de la paie de ce mois : un nouveau calcul ne recréera pas son bulletin. Vous pourrez l&apos;y remettre tant que la paie est en préparation. Son dossier, son
          contrat et ses présences ne changent pas.
        </p>
        {inReview && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">Cette paie est déjà partie en validation : elle reviendra en préparation, à renvoyer ensuite au contrôle.</p>}
        {issued && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">
            Ce bulletin a déjà été validé, et peut-être remis au salarié. Toutes ses versions seront supprimées ; une copie reste dans le journal.
          </p>
        )}
        <Field label="Motif" required={issued} hint={issued ? "Obligatoire (5 caractères au moins)." : "Facultatif."}>
          {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}
        </Field>
      </div>
    </Modal>
  );
}

function VariableModal({ periodId, employees, rubrics, onClose }: { periodId: string; employees: Detail["employees"]; rubrics: Rubric[]; onClose: (reload: boolean) => void }) {
  const toast = useToast();
  const [v, setV] = useState({ employeeId: "", rubricId: "", value: "", percent: false, note: "" });
  const [saving, setSaving] = useState(false);
  const rubric = rubrics.find((r) => r.id === v.rubricId);
  const mode = v.percent && acceptsPercent(rubric) ? "RATE" : rubric?.calcMode;
  const submit = async () => {
    if (!rubric) return;
    setSaving(true);
    const n = Number(v.value || 0);
    try {
      await api(`/api/payroll/periods/${periodId}/variables`, {
        method: "POST",
        json: { employeeId: v.employeeId, rubricId: v.rubricId, amount: mode === "AMOUNT" ? Math.round(n) : null, rate: mode === "RATE" ? n : null, quantity: mode === "HOURS" ? n : null, note: v.note || null },
      });
      toast.success("Élément ajouté. Recalculez les bulletins pour l'intégrer.");
      onClose(true);
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={() => onClose(false)}
      title="Élément variable du mois"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={saving || !v.employeeId || !v.rubricId || !v.value || (mode === "RATE" && Number(v.value) > 100)}>
            Ajouter
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Salarié" required>
          {(id) => (
            <Select id={id} value={v.employeeId} onChange={(e) => setV({ ...v, employeeId: e.target.value })}>
              <option value="">Choisir…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} {e.payrollMatricule ? `· ${e.payrollMatricule}` : ""}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Rubrique" required>
          {(id) => (
            <Select id={id} value={v.rubricId} onChange={(e) => setV({ ...v, rubricId: e.target.value })}>
              <option value="">Choisir…</option>
              {rubrics
                .filter((r) => r.kind === "GAIN" || r.kind === "DEDUCTION")
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.kind === "DEDUCTION" ? "Retenue · " : ""}
                    {r.name} ({r.code})
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {acceptsPercent(rubric) && (
          <Field label="Mode de retenue">
            {(id) => (
              <Select id={id} value={v.percent ? "RATE" : "AMOUNT"} onChange={(e) => setV({ ...v, percent: e.target.value === "RATE", value: "" })}>
                <option value="AMOUNT">Montant (FCFA)</option>
                <option value="RATE">Pourcentage (%) du salaire de base</option>
              </Select>
            )}
          </Field>
        )}
        <Field label={mode === "HOURS" ? "Nombre d'heures" : mode === "RATE" ? "Taux (%)" : "Montant (FCFA)"} required>
          {(id) => <Input id={id} type="number" step="any" min={0} max={mode === "RATE" ? 100 : undefined} value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} />}
        </Field>
        <Field label="Note">
          {(id) => <Input id={id} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} maxLength={300} />}
        </Field>
      </div>
    </Modal>
  );
}

function PreviewModal({ slip, onClose }: { slip: PayslipDoc; onClose: () => void }) {
  const e = slip.snapshot.employee;
  const SECTION: Record<PayLine["section"], string> = { GAIN: "Gains", BENEFIT: "Avantages en nature", DEDUCTION: "Retenues légales", OTHER_DEDUCTION: "Autres retenues", EMPLOYER: "Charges patronales", INFO: "Informations" };
  const groups = (Object.keys(SECTION) as PayLine["section"][]).map((k) => [k, slip.lines.filter((l) => l.section === k)] as const).filter(([, l]) => l.length > 0);
  return (
    <Modal open onClose={onClose} title={`${e.lastName} ${e.firstName}`} description={`Détail du calcul · ${e.payrollMatricule} · version ${slip.version}`} size="xl">
      <div className="space-y-4 text-sm">
        {groups.map(([k, lines]) => (
          <div key={k}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{SECTION[k]}</p>
            <table className="w-full">
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-1">
                      {l.label}
                      {l.note && <span className="block text-xs text-slate-500">{l.note}</span>}
                    </td>
                    <td className="py-1 text-right tabular-nums text-slate-500">{l.base != null ? fmtMoney(l.base) : ""}</td>
                    <td className="w-24 py-1 text-center text-xs text-slate-500">{l.rate ?? ""}</td>
                    <td className="w-28 py-1 text-right font-medium tabular-nums">{fmtMoney(l.gain || l.deduction || l.employer || 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <PayslipTotals slip={slip} />
      </div>
    </Modal>
  );
}
