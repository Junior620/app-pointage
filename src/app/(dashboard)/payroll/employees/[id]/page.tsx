"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, ArrowLeft, Download, FileText, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import type { Structure } from "@prisma/client";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { PeriodStatusBadge } from "@/components/payroll/status";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { ContractFields, EMPTY_CONTRACT, ProfileFields, contractPayload, profileFromApi, type ContractValues, type ProfileValues } from "@/components/payroll/forms";
import { downloadPayslips, type PayslipBatch } from "@/lib/payroll/payslip-pdf";
import { CNPS_STATUS_LABELS, CONTRACT_TYPE_LABELS, PAYMENT_METHOD_LABELS, SITUATION_LABELS, acceptsPercent, fmtMoney, monthLabel } from "@/lib/payroll/labels";
import { can } from "@/lib/payroll/rights";
import { structureBrand } from "@/lib/brand";
import type { PayrollPeriodStatus } from "@prisma/client";

type Rubric = { id: string; code: string; name: string; kind: string; calcMode: "AMOUNT" | "RATE" | "HOURS"; frequency: string; defaultRate: number | null; defaultAmount: number | null };
type Dossier = {
  employee: { id: string; firstName: string; lastName: string; matricule: string; service: string; structure: Structure; clocksIn: boolean };
  profile: Record<string, unknown> & { id: string; payrollMatricule: string; situation: keyof typeof SITUATION_LABELS; cnpsStatus: keyof typeof CNPS_STATUS_LABELS; paymentMethod: keyof typeof PAYMENT_METHOD_LABELS };
  contracts: { id: string; type: keyof typeof CONTRACT_TYPE_LABELS; isAmendment: boolean; startDate: string; endDate: string | null; trialEndDate: string | null; jobTitle: string | null; category: string | null; grade: string | null; baseSalary: number; sursalaire: number; weeklyHours: number; reason: string | null }[];
  items: { id: string; amount: number | null; rate: number | null; quantity: number | null; validFrom: string; validTo: string | null; note: string | null; rubric: Rubric }[];
  loans: { id: string; label: string; principal: number; monthlyInstallment: number; startMonth: string; grantedAt: string; active: boolean; installments: { amount: number; period: { month: string } }[] }[];
  documents: { id: string; type: string; name: string; size: number; createdAt: string }[];
  payslips: { id: string; version: number; status: "DRAFT" | "FINAL" | "SUPERSEDED"; gross: number; net: number; employerCost: number; correctsId: string | null; period: { id: string; month: string; status: PayrollPeriodStatus } }[];
  rubrics: Rubric[];
  history: { id: string; action: string; entity: string; createdAt: string; actor: { name: string } | null }[];
};

const d = (v: string | null | undefined) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "—");
const DOC_TYPES: Record<string, string> = { CONTRAT: "Contrat", AVENANT: "Avenant", IDENTITE: "Pièce d'identité", DIPLOME: "Diplôme", CNPS: "CNPS", BANQUE: "Banque (RIB)", AUTRE: "Autre" };
const ENTITY_LABELS: Record<string, string> = {
  PayrollProfile: "Dossier",
  PayrollContract: "Contrat",
  PayrollEmployeeItem: "Élément fixe",
  PayrollLoan: "Prêt / avance",
  PayrollDocument: "Pièce jointe",
};
const ACTION_LABELS: Record<string, string> = { CREATE: "création", UPDATE: "modification", DELETE: "suppression" };

export default function PayrollEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PayrollGuard>{(me) => <Content me={me} id={id} />}</PayrollGuard>;
}

function Content({ me, id }: { me: PayrollMe; id: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Dossier | null>(null);
  const [modal, setModal] = useState<null | "profile" | "structure" | "contract" | "item" | "loan" | "document">(null);

  const load = useCallback(() => {
    api<Dossier>(`/api/payroll/employees/${id}`)
      .then(setData)
      .catch((e) => toast.error(errorMessage(e)));
  }, [id, toast]);
  useEffect(load, [load]);

  if (!data) return <Skeleton className="h-96 w-full" />;
  const { employee: e, profile: p } = data;
  const editable = can(me.access, e.structure, "edit");
  const current = data.contracts[0];
  const close = (reload = true) => {
    setModal(null);
    if (reload) load();
  };

  const removeItem = async (itemId: string) => {
    if (!(await confirm({ title: "Supprimer cet élément fixe ?", message: "Pour garder l'historique, préférez une date de fin.", tone: "danger", confirmLabel: "Supprimer" }))) return;
    try {
      await api(`/api/payroll/items/${itemId}`, { method: "DELETE" });
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const stopItem = async (itemId: string) => {
    const today = new Date().toISOString().slice(0, 10);
    try {
      await api(`/api/payroll/items/${itemId}`, { method: "PATCH", json: { validTo: today } });
      toast.success("Élément arrêté à la date du jour.");
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const toggleLoan = async (loanId: string, active: boolean) => {
    try {
      await api(`/api/payroll/loans/${loanId}`, { method: "PATCH", json: { active } });
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const downloadSlip = async (slipId: string, month: string) => {
    try {
      const batch = await api<PayslipBatch>(`/api/payroll/payslips/${slipId}`);
      await downloadPayslips(batch, `bulletin-${p.payrollMatricule}-${month}.pdf`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const info: [string, React.ReactNode][] = [
    ["Fonction", (p.jobTitle as string) ?? "—"],
    ["Département", (p.department as string) ?? e.service],
    ["Établissement", (p.establishment as string) ?? "—"],
    ["Supérieur hiérarchique", (p.managerName as string) || "—"],
    ["Catégorie · échelon", [p.category, p.grade].filter(Boolean).join(" · ") || "—"],
    ["Date d'embauche", d(p.hireDate as string)],
    ["N° CNPS", `${(p.cnpsNumber as string) ?? "—"} (${CNPS_STATUS_LABELS[p.cnpsStatus]})`],
    ["Paiement", `${PAYMENT_METHOD_LABELS[p.paymentMethod]}${p.bankName ? ` · ${p.bankName}` : ""}`],
    ["N° de compte", (p.bankAccount as string) ?? "—"],
    ["Téléphone", (p.phone as string) ?? "—"],
    ["Urgence", [p.emergencyName, p.emergencyPhone].filter(Boolean).join(" · ") || "—"],
  ];

  return (
    <div className="space-y-6">
      <Link href="/payroll/employees" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Dossiers salariés
      </Link>
      <PageHeader
        title={`${e.lastName} ${e.firstName}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StructureBadge value={e.structure} />
            <span className="font-mono text-xs">{p.payrollMatricule}</span>
            <span className="text-slate-400">·</span>
            <span className="text-xs">pointage {e.matricule}</span>
            <Badge tone={p.situation === "ACTIF" ? "success" : "warning"}>{SITUATION_LABELS[p.situation]}</Badge>
            {!e.clocksIn && <Badge tone="neutral">Sans pointage WhatsApp</Badge>}
          </span>
        }
        actions={
          editable && (
            <>
              <Button variant="secondary" onClick={() => setModal("structure")}>
                <Building2 className="h-4 w-4" /> Changer de société
              </Button>
              <Button variant="secondary" onClick={() => setModal("profile")}>
                <Pencil className="h-4 w-4" /> Modifier le dossier
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Informations" />
          <CardBody>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {info.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-slate-500">{k}</dt>
                  <dd className="text-sm font-medium text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Contrat en cours"
            actions={
              editable && (
                <Button size="sm" variant="secondary" onClick={() => setModal("contract")}>
                  <Plus className="h-4 w-4" /> {current ? "Avenant" : "Contrat"}
                </Button>
              )
            }
          />
          <CardBody>
            {current ? (
              <div className="space-y-2 text-sm">
                <p className="font-semibold">
                  {CONTRACT_TYPE_LABELS[current.type]} {current.isAmendment && <Badge tone="info">avenant</Badge>}
                </p>
                <p className="text-slate-600">
                  Du {d(current.startDate)} {current.endDate ? `au ${d(current.endDate)}` : "(durée indéterminée)"}
                </p>
                {current.trialEndDate && <p className="text-slate-600">Essai jusqu&apos;au {d(current.trialEndDate)}</p>}
                <p>
                  Salaire de base <strong className="tabular-nums">{fmtMoney(current.baseSalary)}</strong> FCFA
                </p>
                {current.sursalaire > 0 && <p>Sursalaire {fmtMoney(current.sursalaire)} FCFA</p>}
                <p className="text-slate-500">{current.weeklyHours} h par semaine</p>
              </div>
            ) : (
              <p className="text-sm text-amber-700">Aucun contrat : le salarié ne peut pas être payé.</p>
            )}
            {data.contracts.length > 1 && (
              <details className="mt-3 text-xs text-slate-600">
                <summary className="cursor-pointer">Historique ({data.contracts.length - 1})</summary>
                <ul className="mt-2 space-y-1">
                  {data.contracts.slice(1).map((c) => (
                    <li key={c.id}>
                      {d(c.startDate)} · {CONTRACT_TYPE_LABELS[c.type]} · {fmtMoney(c.baseSalary)} FCFA{c.reason ? ` · ${c.reason}` : ""}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Éléments fixes"
          description="Primes et indemnités versées chaque mois, reprises automatiquement dans le calcul."
          actions={
            editable && (
              <Button size="sm" variant="secondary" onClick={() => setModal("item")}>
                <Plus className="h-4 w-4" /> Ajouter
              </Button>
            )
          }
        />
        <CardBody>
          {data.items.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun élément fixe.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-1.5">Rubrique</th>
                    <th className="py-1.5 pr-3 text-right">Montant / taux</th>
                    <th className="py-1.5 pl-8">Période</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((it) => {
                    const ended = it.validTo && it.validTo.slice(0, 10) < new Date().toISOString().slice(0, 10);
                    return (
                      <tr key={it.id} className={`border-t border-slate-100 ${ended ? "text-slate-400" : ""}`}>
                        <td className="py-1.5">
                          {it.rubric.name} <span className="font-mono text-xs text-slate-400">{it.rubric.code}</span>
                          {it.note && <p className="text-xs text-slate-500">{it.note}</p>}
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums">
                          {it.rubric.calcMode === "RATE" || (it.rate != null && it.amount == null && it.rubric.calcMode === "AMOUNT") ? `${it.rate ?? it.rubric.defaultRate ?? 0} %` : it.rubric.calcMode === "HOURS" ? `${it.quantity ?? 0} h` : fmtMoney(it.amount ?? 0)}
                        </td>
                        <td className="whitespace-nowrap py-1.5 pl-8 text-xs text-slate-600">
                          {d(it.validFrom)} → {it.validTo ? d(it.validTo) : "…"}
                        </td>
                        <td className="py-1.5 text-right">
                          {editable && (
                            <span className="inline-flex gap-1">
                              {!it.validTo && (
                                <Button size="sm" variant="ghost" onClick={() => stopItem(it.id)}>
                                  Arrêter
                                </Button>
                              )}
                              <Button size="icon-sm" variant="ghost" onClick={() => removeItem(it.id)} aria-label="Supprimer">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Prêts et avances"
            description="La mensualité est retenue automatiquement chaque mois jusqu'au remboursement."
            actions={
              editable && (
                <Button size="sm" variant="secondary" onClick={() => setModal("loan")}>
                  <Plus className="h-4 w-4" /> Ajouter
                </Button>
              )
            }
          />
          <CardBody>
            {data.loans.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun prêt.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {data.loans.map((l) => {
                  const paid = l.installments.reduce((a, i) => a + Math.abs(i.amount), 0);
                  const left = Math.max(0, l.principal - paid);
                  return (
                    <li key={l.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium">{l.label}</p>
                        <Badge tone={left === 0 ? "success" : l.active ? "info" : "neutral"}>{left === 0 ? "Remboursé" : l.active ? "En cours" : "Suspendu"}</Badge>
                      </div>
                      <p className="mt-1 text-slate-600">
                        {fmtMoney(l.principal)} FCFA · {fmtMoney(l.monthlyInstallment)} / mois à partir de {monthLabel(l.startMonth)}
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full bg-brand-500" style={{ width: `${Math.min(100, (paid / l.principal) * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">Reste {fmtMoney(left)} FCFA</p>
                      {editable && left > 0 && (
                        <Button size="sm" variant="ghost" className="mt-1" onClick={() => toggleLoan(l.id, !l.active)}>
                          {l.active ? "Suspendre les retenues" : "Reprendre les retenues"}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Pièces jointes"
            actions={
              editable && (
                <Button size="sm" variant="secondary" onClick={() => setModal("document")}>
                  <Paperclip className="h-4 w-4" /> Joindre
                </Button>
              )
            }
          />
          <CardBody>
            {data.documents.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune pièce jointe.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {data.documents.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-2">
                    <a href={`/api/payroll/documents/${doc.id}`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 hover:text-brand-700">
                      <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                      <span className="truncate">{doc.name}</span>
                    </a>
                    <span className="shrink-0 text-xs text-slate-500">
                      {DOC_TYPES[doc.type] ?? doc.type} · {d(doc.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Bulletins" description="Bulletins validés et régularisations." />
        <CardBody>
          {data.payslips.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun bulletin.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-1.5">Mois</th>
                    <th className="py-1.5">Statut de la paie</th>
                    <th className="py-1.5 text-right">Brut</th>
                    <th className="py-1.5 text-right">Net à payer</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.payslips.map((s) => (
                    <tr key={s.id} className={`border-t border-slate-100 ${s.status === "SUPERSEDED" ? "text-slate-400 line-through" : ""}`}>
                      <td className="py-1.5 first-letter:uppercase">
                        {monthLabel(s.period.month)}
                        {s.version > 1 && <span className="ml-1 text-xs text-slate-500">v{s.version}{s.correctsId ? " · régularisation" : ""}</span>}
                      </td>
                      <td className="py-1.5">
                        <PeriodStatusBadge status={s.period.status} />
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{fmtMoney(s.gross)}</td>
                      <td className="py-1.5 text-right font-medium tabular-nums">{fmtMoney(s.net)}</td>
                      <td className="py-1.5 text-right">
                        <Button size="sm" variant="ghost" onClick={() => downloadSlip(s.id, s.period.month)}>
                          <Download className="h-4 w-4" /> PDF
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Historique des modifications" description="Qui a modifié quoi dans ce dossier." />
        <CardBody>
          {data.history.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune modification enregistrée.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {data.history.map((h) => (
                <li key={h.id} className="flex justify-between gap-3">
                  <span>
                    {ENTITY_LABELS[h.entity] ?? h.entity} : {ACTION_LABELS[h.action] ?? h.action.toLowerCase()}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {h.actor?.name ?? "—"} · {new Date(h.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {modal === "structure" && <StructureModal id={id} structure={e.structure} matricule={p.payrollMatricule} me={me} onClose={close} />}
      {modal === "profile" && <ProfileModal id={id} initial={profileFromApi(p)} structure={e.structure} matricule={p.payrollMatricule} me={me} onClose={close} />}
      {modal === "contract" && <ContractModal id={id} current={current} onClose={close} />}
      {modal === "item" && <ItemModal id={id} rubrics={data.rubrics} onClose={close} />}
      {modal === "loan" && <LoanModal id={id} onClose={close} />}
      {modal === "document" && <DocumentModal id={id} onClose={close} />}
    </div>
  );
}

function SaveModal({ title, description, onClose, onSubmit, children, size = "lg" }: { title: string; description?: string; onClose: (reload?: boolean) => void; onSubmit: () => Promise<void>; children: React.ReactNode; size?: "md" | "lg" | "xl" }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const formId = `form-${title.replace(/\W/g, "")}`;
  return (
    <Modal
      open
      onClose={() => onClose(false)}
      title={title}
      description={description}
      size={size}
      dismissible={!saving}
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)} disabled={saving}>
            Annuler
          </Button>
          <Button type="submit" form={formId} disabled={saving}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          try {
            await onSubmit();
            toast.success("Enregistré.");
            onClose(true);
          } catch (err) {
            toast.error(errorMessage(err));
            setSaving(false);
          }
        }}
      >
        {children}
      </form>
    </Modal>
  );
}

/** Société du salarié. Celles où l'utilisateur ne peut pas modifier les dossiers sont affichées mais bloquées. */
function EmployerField({ me, current, value, onChange, matricule }: { me: PayrollMe; current: string; value: string; onChange: (v: string) => void; matricule: string }) {
  const name = (s: string) => me.employers.find((x) => x.structure === s)?.legalName ?? structureBrand(s)?.name ?? s;
  const blocked = me.structures.filter((s) => s !== current && !can(me.access, s, "edit"));
  return (
    <div className="space-y-2">
      <Field
        label="Société (employeur)"
        hint={blocked.length ? `Pour passer un salarié chez ${blocked.map(name).join(", ")}, il vous faut un profil gestionnaire ou administrateur fonctionnel dans cette société (Paie › Accès paie).` : undefined}
      >
        {(fid) => (
          <Select id={fid} value={value} onChange={(ev) => onChange(ev.target.value)}>
            {me.structures.map((s) => (
              <option key={s} value={s} disabled={blocked.includes(s)}>
                {name(s)}
                {blocked.includes(s) ? " (accès paie requis)" : ""}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {value !== current && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
          Le salarié passera chez {name(value)} : nouveau matricule dans sa série (l&apos;actuel, {matricule}, reste dans l&apos;historique), rattachement à cette société aussi pour le
          pointage. Ses bulletins validés restent dans l&apos;ancienne société ; un bulletin provisoire d&apos;un mois encore en préparation y est supprimé.
        </p>
      )}
    </div>
  );
}

function StructureModal({ id, structure: current, matricule, me, onClose }: { id: string; structure: string; matricule: string; me: PayrollMe; onClose: (r?: boolean) => void }) {
  const [structure, setStructure] = useState<string>(current);
  return (
    <SaveModal title="Changer de société" onClose={onClose} onSubmit={() => api(`/api/payroll/employees/${id}/structure`, { method: "POST", json: { structure } }).then(() => undefined)}>
      <EmployerField me={me} current={current} value={structure} onChange={setStructure} matricule={matricule} />
    </SaveModal>
  );
}

function ProfileModal({
  id,
  initial,
  structure: current,
  matricule,
  me,
  onClose,
}: {
  id: string;
  initial: ProfileValues;
  structure: string;
  matricule: string;
  me: PayrollMe;
  onClose: (r?: boolean) => void;
}) {
  const [v, setV] = useState(initial);
  const [structure, setStructure] = useState<string>(current);
  return (
    <SaveModal
      title="Modifier le dossier"
      size="xl"
      onClose={onClose}
      onSubmit={() => api(`/api/payroll/employees/${id}`, { method: "PATCH", json: { ...v, structure } }).then(() => undefined)}
    >
      <EmployerField me={me} current={current} value={structure} onChange={setStructure} matricule={matricule} />
      <ProfileFields v={v} set={(p) => setV({ ...v, ...p })} />
    </SaveModal>
  );
}

function ContractModal({ id, current, onClose }: { id: string; current?: Dossier["contracts"][number]; onClose: (r?: boolean) => void }) {
  const [v, setV] = useState<ContractValues>(
    current
      ? {
          ...EMPTY_CONTRACT,
          type: current.type,
          jobTitle: current.jobTitle ?? "",
          category: current.category ?? "",
          grade: current.grade ?? "",
          baseSalary: String(current.baseSalary),
          sursalaire: String(current.sursalaire),
          weeklyHours: String(current.weeklyHours),
          endDate: current.endDate?.slice(0, 10) ?? "",
        }
      : EMPTY_CONTRACT
  );
  return (
    <SaveModal
      title={current ? "Nouvel avenant" : "Nouveau contrat"}
      description={current ? "L'avenant remplace le contrat en cours à sa date d'effet ; l'ancien reste dans l'historique." : undefined}
      onClose={onClose}
      onSubmit={() => api(`/api/payroll/employees/${id}/contracts`, { method: "POST", json: contractPayload(v, !!current) }).then(() => undefined)}
    >
      <ContractFields v={v} set={(p) => setV({ ...v, ...p })} amendment={!!current} />
    </SaveModal>
  );
}

function ItemModal({ id, rubrics, onClose }: { id: string; rubrics: Rubric[]; onClose: (r?: boolean) => void }) {
  const gains = rubrics.filter((r) => r.kind === "GAIN" || r.kind === "DEDUCTION");
  const [v, setV] = useState({ rubricId: "", amount: "", rate: "", quantity: "", percent: false, validFrom: new Date().toISOString().slice(0, 8) + "01", validTo: "", note: "" });
  const rubric = rubrics.find((r) => r.id === v.rubricId);
  const mode = v.percent && acceptsPercent(rubric) ? "RATE" : rubric?.calcMode;
  return (
    <SaveModal
      title="Ajouter un élément fixe"
      onClose={onClose}
      onSubmit={() =>
        api(`/api/payroll/employees/${id}/items`, {
          method: "POST",
          json: {
            rubricId: v.rubricId,
            amount: mode === "AMOUNT" ? Number(v.amount || 0) : null,
            rate: mode === "RATE" ? Number(v.rate || rubric?.defaultRate || 0) : null,
            quantity: mode === "HOURS" ? Number(v.quantity || 0) : null,
            validFrom: v.validFrom,
            validTo: v.validTo || null,
            note: v.note || null,
          },
        }).then(() => undefined)
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Rubrique" required className="sm:col-span-2">
          {(fid) => (
            <Select id={fid} value={v.rubricId} onChange={(e) => setV({ ...v, rubricId: e.target.value })} required>
              <option value="">Choisir…</option>
              {gains.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </Select>
          )}
        </Field>
        {acceptsPercent(rubric) && (
          <Field label="Mode de retenue" className="sm:col-span-2">
            {(fid) => (
              <Select id={fid} value={v.percent ? "RATE" : "AMOUNT"} onChange={(e) => setV({ ...v, percent: e.target.value === "RATE" })}>
                <option value="AMOUNT">Montant (FCFA)</option>
                <option value="RATE">Pourcentage (%) du salaire de base</option>
              </Select>
            )}
          </Field>
        )}
        {mode === "RATE" ? (
          <Field label="Taux (%)" required={rubric?.defaultRate == null} hint={rubric?.defaultRate != null ? `Par défaut : ${rubric.defaultRate} %` : undefined}>
            {(fid) => <Input id={fid} type="number" step="0.01" min={0} max={100} value={v.rate} onChange={(e) => setV({ ...v, rate: e.target.value })} required={rubric?.defaultRate == null} />}
          </Field>
        ) : mode === "HOURS" ? (
          <Field label="Nombre d'heures">
            {(fid) => <Input id={fid} type="number" step="0.5" value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} />}
          </Field>
        ) : (
          <Field label="Montant mensuel (FCFA)" required>
            {(fid) => <Input id={fid} type="number" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required />}
          </Field>
        )}
        <div />
        <Field label="À partir du" required>
          {(fid) => <Input id={fid} type="date" value={v.validFrom} onChange={(e) => setV({ ...v, validFrom: e.target.value })} required />}
        </Field>
        <Field label="Jusqu'au" hint="Vide : sans fin">
          {(fid) => <Input id={fid} type="date" value={v.validTo} onChange={(e) => setV({ ...v, validTo: e.target.value })} />}
        </Field>
        <Field label="Note" className="sm:col-span-2">
          {(fid) => <Input id={fid} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />}
        </Field>
      </div>
    </SaveModal>
  );
}

function LoanModal({ id, onClose }: { id: string; onClose: (r?: boolean) => void }) {
  const today = new Date().toISOString();
  const [v, setV] = useState({ label: "Avance sur salaire", principal: "", monthlyInstallment: "", startMonth: today.slice(0, 7), grantedAt: today.slice(0, 10), note: "" });
  return (
    <SaveModal title="Nouveau prêt ou avance" onClose={onClose} onSubmit={() => api(`/api/payroll/employees/${id}/loans`, { method: "POST", json: v }).then(() => undefined)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Libellé" required className="sm:col-span-2">
          {(fid) => <Input id={fid} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} required />}
        </Field>
        <Field label="Montant accordé (FCFA)" required>
          {(fid) => <Input id={fid} type="number" value={v.principal} onChange={(e) => setV({ ...v, principal: e.target.value })} required />}
        </Field>
        <Field label="Retenue mensuelle (FCFA)" required>
          {(fid) => <Input id={fid} type="number" value={v.monthlyInstallment} onChange={(e) => setV({ ...v, monthlyInstallment: e.target.value })} required />}
        </Field>
        <Field label="Date d'octroi" required>
          {(fid) => <Input id={fid} type="date" value={v.grantedAt} onChange={(e) => setV({ ...v, grantedAt: e.target.value })} required />}
        </Field>
        <Field label="Première retenue (mois)" required>
          {(fid) => <Input id={fid} type="month" value={v.startMonth} onChange={(e) => setV({ ...v, startMonth: e.target.value })} required />}
        </Field>
        <Field label="Note" className="sm:col-span-2">
          {(fid) => <Input id={fid} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />}
        </Field>
      </div>
    </SaveModal>
  );
}

function DocumentModal({ id, onClose }: { id: string; onClose: (r?: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState("CONTRAT");
  return (
    <SaveModal
      title="Joindre une pièce"
      description="PDF, image ou Word, 10 Mo au plus."
      size="md"
      onClose={onClose}
      onSubmit={async () => {
        if (!file) throw new Error("Choisissez un fichier.");
        const fd = new FormData();
        fd.append("file", file);
        fd.append("type", type);
        const res = await fetch(`/api/payroll/employees/${id}/documents`, { method: "POST", body: fd });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Échec de l'envoi");
      }}
    >
      <div className="space-y-3">
        <Field label="Type de pièce">
          {(fid) => (
            <Select id={fid} value={type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(DOC_TYPES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Fichier" required>
          {(fid) => <Input id={fid} type="file" className="py-2" accept=".pdf,.jpg,.jpeg,.png,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />}
        </Field>
      </div>
    </SaveModal>
  );
}

