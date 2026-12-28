"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { CheckCircle2, Pencil, Plus, ShieldAlert } from "lucide-react";
import type { Structure } from "@prisma/client";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toaster";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { useUrlFilters } from "@/lib/use-url-filters";
import { CALC_MODE_LABELS, RUBRIC_BASE_LABELS, RUBRIC_FREQUENCY_LABELS, RUBRIC_KIND_LABELS, fmtMoney } from "@/lib/payroll/labels";
import { can, canAny } from "@/lib/payroll/rights";
import { EMPTY_TRANSFER_SETTINGS, TRANSFER_LAYOUTS, layoutOf, type TransferLayout, type TransferSettings } from "@/lib/payroll/transfer-order";
import { cn } from "@/lib/utils";

const TABS = { parametres: "Taux et barèmes", rubriques: "Rubriques", employeurs: "Sociétés" } as const;
type Tab = keyof typeof TABS;

export default function PayrollSettingsPage() {
  return (
    <Suspense fallback={null}>
      <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>
    </Suspense>
  );
}

function Content({ me }: { me: PayrollMe }) {
  const [f, setF] = useUrlFilters({ onglet: "parametres" });
  const tab = (f.onglet in TABS ? f.onglet : "parametres") as Tab;
  return (
    <div className="space-y-6">
      <PageHeader title="Paramètres paie" description="Aucun taux n'est écrit dans le code : chaque valeur est datée, et l'ancienne reste appliquée aux mois passés." />
      <div className="flex gap-1 border-b border-slate-200">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setF({ onglet: t })}
            className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium", tab === t ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800")}
          >
            {TABS[t]}
          </button>
        ))}
      </div>
      {tab === "parametres" && <Parameters me={me} />}
      {tab === "rubriques" && <Rubrics me={me} />}
      {tab === "employeurs" && <Employers me={me} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Paramètres */

type Bracket = { upTo: number | null; rate?: number; amount?: number; rubric?: string };
type Param = { id: string; key: string; label: string; value: number | null; table: Bracket[] | string[] | null; unit: string; effectiveFrom: string; effectiveTo: string | null; validated: boolean; validatedAt: string | null; source: string | null };

const day = (v: string | null) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "");

function showValue(p: Param) {
  if (p.value != null) return p.unit === "%" ? `${p.value} %` : p.unit === "FCFA" ? `${fmtMoney(p.value)} FCFA` : `${p.value} ${p.unit}`;
  if (Array.isArray(p.table)) {
    if (p.table.every((x) => typeof x === "string")) return (p.table as string[]).join(", ");
    return `${p.table.length} tranches`;
  }
  return "—";
}

function Parameters({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Param[] | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [editing, setEditing] = useState<Param | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const canValidate = canAny(me.access, "verifyDaf") || canAny(me.access, "settings");
  const canEdit = canAny(me.access, "settings");

  const load = useCallback(() => {
    api<{ data: Param[]; order: string[] }>("/api/payroll/parameters")
      .then((r) => {
        setRows(r.data);
        setOrder(r.order);
      })
      .catch((e) => toast.error(errorMessage(e)));
  }, [toast]);
  useEffect(load, [load]);

  if (!rows) return <Skeleton className="h-64 w-full" />;
  const keys = [...new Set([...order, ...rows.map((r) => r.key)])].filter((k) => rows.some((r) => r.key === k));
  const pending = rows.filter((r) => !r.validated && !r.effectiveTo);

  const validate = async (p: Param) => {
    if (!(await confirm({ title: `Valider « ${p.label} » ?`, message: `Valeur en vigueur depuis le ${day(p.effectiveFrom)} : ${showValue(p)}. Vous confirmez qu'elle est conforme à la réglementation.`, confirmLabel: "Valider" }))) return;
    try {
      await api(`/api/payroll/parameters/${p.id}`, { method: "PATCH" });
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const validateAll = async () => {
    if (!(await confirm({ title: `Valider les ${pending.length} paramètres en attente ?`, message: "Faites-le seulement après les avoir comparés à la réglementation en vigueur (Code général des impôts, CNPS).", confirmLabel: "Tout valider" }))) return;
    try {
      for (const p of pending) await api(`/api/payroll/parameters/${p.id}`, { method: "PATCH" });
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <p className="flex-1">
            <strong>{pending.length} valeur(s) à valider.</strong> Les taux pré-remplis sont ceux connus à ce jour pour le Cameroun. La DAF ou un expert-comptable doit les confirmer avant la
            première vraie paie.
          </p>
          {canValidate && (
            <Button size="sm" variant="warning" onClick={validateAll}>
              Tout valider
            </Button>
          )}
        </div>
      )}
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2">Paramètre</th>
              <th className="px-2 py-2">Valeur en vigueur</th>
              <th className="px-2 py-2">Depuis</th>
              <th className="px-2 py-2">Statut</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const versions = rows.filter((r) => r.key === k);
              const cur = versions[0];
              const tableShown = open === k && Array.isArray(cur.table) && cur.table.length > 0 && typeof cur.table[0] === "object";
              return (
                <FragmentRow key={k}>
                  <tr className="border-t border-slate-100 align-top">
                    <td className="px-4 py-2">
                      <p className="font-medium text-slate-900">{cur.label}</p>
                      <p className="font-mono text-[11px] text-slate-400">{k}</p>
                      {cur.source && <p className="text-xs text-slate-500">{cur.source}</p>}
                    </td>
                    <td className="px-2 py-2">
                      {Array.isArray(cur.table) && typeof cur.table[0] === "object" ? (
                        <button type="button" className="text-brand-700 underline" onClick={() => setOpen(open === k ? null : k)}>
                          {showValue(cur)}
                        </button>
                      ) : (
                        <span className="tabular-nums">{showValue(cur)}</span>
                      )}
                      {versions.length > 1 && <p className="text-xs text-slate-500">{versions.length - 1} version(s) antérieure(s)</p>}
                    </td>
                    <td className="px-2 py-2 text-xs">{day(cur.effectiveFrom)}</td>
                    <td className="px-2 py-2">{cur.validated ? <Badge tone="success">Validé</Badge> : <Badge tone="warning">À valider</Badge>}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      {!cur.validated && canValidate && (
                        <Button size="sm" variant="ghost" onClick={() => validate(cur)}>
                          <CheckCircle2 className="h-4 w-4" /> Valider
                        </Button>
                      )}
                      {canEdit && (
                        <Button size="icon-sm" variant="ghost" onClick={() => setEditing(cur)} aria-label="Nouvelle valeur">
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                  {tableShown && (
                    <tr>
                      <td colSpan={5} className="bg-slate-50 px-6 py-2">
                        <BracketTable rows={cur.table as Bracket[]} />
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
      </Card>
      {editing && <ParamModal param={editing} onClose={(r) => (setEditing(null), r && load())} />}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function BracketTable({ rows }: { rows: Bracket[] }) {
  return (
    <table className="text-xs">
      <tbody>
        {rows.map((b, i) => {
          const from = i === 0 ? 0 : (rows[i - 1].upTo ?? 0);
          return (
            <tr key={i}>
              <td className="pr-4 text-slate-600">{b.upTo == null ? `Au-delà de ${fmtMoney(from)}` : `${fmtMoney(from)} à ${fmtMoney(b.upTo)}`}</td>
              <td className="font-medium tabular-nums">{b.rate != null ? `${b.rate} %` : b.amount != null ? `${fmtMoney(b.amount)} FCFA` : (b.rubric ?? "")}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ParamModal({ param, onClose }: { param: Param; onClose: (reload: boolean) => void }) {
  const toast = useToast();
  const isTable = Array.isArray(param.table);
  const [value, setValue] = useState(param.value != null ? String(param.value) : "");
  const [table, setTable] = useState(isTable ? JSON.stringify(param.table, null, 1) : "");
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 8) + "01");
  const [source, setSource] = useState(param.source ?? "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      let parsed: unknown = null;
      if (isTable) {
        try {
          parsed = JSON.parse(table);
        } catch {
          throw new Error("Barème illisible : vérifiez le format.");
        }
      }
      await api("/api/payroll/parameters", { method: "POST", json: { key: param.key, value: isTable ? null : Number(value), table: isTable ? parsed : null, effectiveFrom: from, source } });
      toast.success("Nouvelle valeur enregistrée, à valider.");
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
      title={param.label}
      description="La valeur actuelle s'arrête la veille de la date d'effet et reste appliquée aux mois antérieurs. Même date d'effet : la valeur est corrigée."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            Annuler
          </Button>
          <Button onClick={save} disabled={saving}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {isTable ? (
          <Field label="Barème" className="sm:col-span-2" hint="Une tranche par ligne : upTo = plafond de la tranche (null pour la dernière), rate en %, ou amount en FCFA.">
            {(id) => <Textarea id={id} value={table} onChange={(e) => setTable(e.target.value)} className="min-h-[220px] font-mono text-xs" />}
          </Field>
        ) : (
          <Field label={`Valeur (${param.unit})`} required>
            {(id) => <Input id={id} type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} />}
          </Field>
        )}
        <Field label="Date d'effet" required>
          {(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}
        </Field>
        <Field label="Source" className="sm:col-span-2" hint="Texte de référence : loi de finances, circulaire CNPS…">
          {(id) => <Input id={id} value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} />}
        </Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Rubriques */

type Rubric = {
  id: string;
  code: string;
  name: string;
  kind: keyof typeof RUBRIC_KIND_LABELS;
  frequency: keyof typeof RUBRIC_FREQUENCY_LABELS;
  calcMode: keyof typeof CALC_MODE_LABELS;
  base: keyof typeof RUBRIC_BASE_LABELS | null;
  defaultRate: number | null;
  defaultAmount: number | null;
  inGross: boolean;
  taxable: boolean;
  cnps: boolean;
  cashPaid: boolean;
  accountCode: string | null;
  validFrom: string | null;
  validTo: string | null;
  sortOrder: number;
  active: boolean;
  system: boolean;
  notes: string | null;
};

const EMPTY_RUBRIC: Omit<Rubric, "id" | "system"> = {
  code: "",
  name: "",
  kind: "GAIN",
  frequency: "VARIABLE",
  calcMode: "AMOUNT",
  base: null,
  defaultRate: null,
  defaultAmount: null,
  inGross: true,
  taxable: true,
  cnps: true,
  cashPaid: true,
  accountCode: "",
  validFrom: null,
  validTo: null,
  sortOrder: 100,
  active: true,
  notes: "",
};

function Rubrics({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [rows, setRows] = useState<Rubric[] | null>(null);
  const [editing, setEditing] = useState<Partial<Rubric> | null>(null);
  const canEdit = canAny(me.access, "settings");
  const load = useCallback(() => {
    api<{ data: Rubric[] }>("/api/payroll/rubrics")
      .then((r) => setRows(r.data))
      .catch((e) => toast.error(errorMessage(e)));
  }, [toast]);
  useEffect(load, [load]);
  if (!rows) return <Skeleton className="h-64 w-full" />;
  const flag = (on: boolean, label: string) => <span className={cn("rounded px-1.5 py-0.5 text-[11px]", on ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-400 line-through")}>{label}</span>;
  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="flex justify-end">
          <Button onClick={() => setEditing({ ...EMPTY_RUBRIC })}>
            <Plus className="h-4 w-4" /> Nouvelle rubrique
          </Button>
        </div>
      )}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2">Rubrique</th>
                <th className="px-2 py-2">Nature</th>
                <th className="px-2 py-2">Calcul</th>
                <th className="px-2 py-2">Soumis à</th>
                <th className="px-2 py-2">Compte</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cn("border-t border-slate-100", !r.active && "opacity-50")}>
                  <td className="px-4 py-2">
                    <p className="font-medium">{r.name}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {r.code}
                      {r.system && " · système"}
                    </p>
                  </td>
                  <td className="px-2 py-2">
                    {RUBRIC_KIND_LABELS[r.kind]}
                    <p className="text-xs text-slate-500">{RUBRIC_FREQUENCY_LABELS[r.frequency]}</p>
                  </td>
                  <td className="px-2 py-2 text-xs">
                    {CALC_MODE_LABELS[r.calcMode]}
                    {r.calcMode === "RATE" && r.base && <p className="text-slate-500">{r.defaultRate ?? "?"} % × {RUBRIC_BASE_LABELS[r.base]}</p>}
                    {r.calcMode === "HOURS" && r.defaultRate != null && <p className="text-slate-500">majoration × {r.defaultRate}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <span className="flex flex-wrap gap-1">
                      {flag(r.inGross, "brut")}
                      {flag(r.taxable, "IRPP")}
                      {flag(r.cnps, "CNPS")}
                      {flag(r.cashPaid, "versé")}
                    </span>
                  </td>
                  <td className="px-2 py-2 font-mono text-xs">{r.accountCode ?? ""}</td>
                  <td className="px-4 py-2 text-right">
                    {canEdit && (
                      <Button size="icon-sm" variant="ghost" onClick={() => setEditing(r)} aria-label={`Modifier ${r.name}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {editing && <RubricModal rubric={editing} onClose={(r) => (setEditing(null), r && load())} />}
    </div>
  );
}

function RubricModal({ rubric, onClose }: { rubric: Partial<Rubric>; onClose: (reload: boolean) => void }) {
  const toast = useToast();
  const [v, setV] = useState({ ...EMPTY_RUBRIC, ...rubric });
  const [saving, setSaving] = useState(false);
  const isNew = !rubric.id;
  const set = (p: Partial<Rubric>) => setV({ ...v, ...p });
  const save = async () => {
    setSaving(true);
    try {
      const payload = { ...v, validFrom: v.validFrom?.slice(0, 10) || null, validTo: v.validTo?.slice(0, 10) || null, accountCode: v.accountCode || null, notes: v.notes || null };
      await api(isNew ? "/api/payroll/rubrics" : `/api/payroll/rubrics/${rubric.id}`, { method: isNew ? "POST" : "PATCH", json: payload });
      toast.success("Rubrique enregistrée.");
      onClose(true);
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  };
  const check = (key: "inGross" | "taxable" | "cnps" | "cashPaid" | "active", label: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={!!v[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      <span>
        {label}
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  );
  return (
    <Modal
      open
      onClose={() => onClose(false)}
      title={isNew ? "Nouvelle rubrique" : v.name}
      description={rubric.system ? "Rubrique système : code, nature et mode de calcul sont fixes." : "Les bulletins déjà calculés gardent leurs valeurs."}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            Annuler
          </Button>
          <Button onClick={save} disabled={saving || !v.code || !v.name}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Code" required>
          {(id) => <Input id={id} value={v.code} disabled={rubric.system} onChange={(e) => set({ code: e.target.value.toUpperCase() })} maxLength={20} />}
        </Field>
        <Field label="Libellé" required className="sm:col-span-2">
          {(id) => <Input id={id} value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} />}
        </Field>
        <Field label="Nature">
          {(id) => (
            <Select id={id} value={v.kind} disabled={rubric.system} onChange={(e) => set({ kind: e.target.value as Rubric["kind"] })}>
              {Object.entries(RUBRIC_KIND_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Fréquence">
          {(id) => (
            <Select id={id} value={v.frequency} onChange={(e) => set({ frequency: e.target.value as Rubric["frequency"] })}>
              {Object.entries(RUBRIC_FREQUENCY_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Mode de calcul">
          {(id) => (
            <Select id={id} value={v.calcMode} disabled={rubric.system} onChange={(e) => set({ calcMode: e.target.value as Rubric["calcMode"] })}>
              {Object.entries(CALC_MODE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {v.calcMode === "RATE" && (
          <Field label="Base">
            {(id) => (
              <Select id={id} value={v.base ?? "BASE_SALARY"} onChange={(e) => set({ base: e.target.value as Rubric["base"] })}>
                {Object.entries(RUBRIC_BASE_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {v.calcMode !== "AMOUNT" && (
          <Field label={v.calcMode === "HOURS" ? "Coefficient (ex. 1.2)" : "Taux par défaut (%)"}>
            {(id) => <Input id={id} type="number" step="any" value={v.defaultRate ?? ""} onChange={(e) => set({ defaultRate: e.target.value === "" ? null : Number(e.target.value) })} />}
          </Field>
        )}
        {v.calcMode === "AMOUNT" && (
          <Field label="Montant par défaut (FCFA)">
            {(id) => <Input id={id} type="number" value={v.defaultAmount ?? ""} onChange={(e) => set({ defaultAmount: e.target.value === "" ? null : Number(e.target.value) })} />}
          </Field>
        )}
        <Field label="Compte comptable">
          {(id) => <Input id={id} value={v.accountCode ?? ""} onChange={(e) => set({ accountCode: e.target.value })} maxLength={20} />}
        </Field>
        <Field label="Ordre d'affichage">
          {(id) => <Input id={id} type="number" value={v.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} />}
        </Field>
        <Field label="Valable du">
          {(id) => <Input id={id} type="date" value={v.validFrom?.slice(0, 10) ?? ""} onChange={(e) => set({ validFrom: e.target.value || null })} />}
        </Field>
        <Field label="Au">
          {(id) => <Input id={id} type="date" value={v.validTo?.slice(0, 10) ?? ""} onChange={(e) => set({ validTo: e.target.value || null })} />}
        </Field>
        {v.kind === "GAIN" && (
          <div className="grid gap-2 sm:col-span-3 sm:grid-cols-2">
            {check("inGross", "Compte dans le salaire brut", "Décoché : remboursement de frais, avantage hors brut…")}
            {check("taxable", "Imposable (IRPP, CAC, CFC…)", "Décoché : indemnité exonérée dans la limite légale.")}
            {check("cnps", "Soumis à cotisation CNPS", "")}
            {check("cashPaid", "Versé en argent", "Décoché : avantage en nature (logement, véhicule…).")}
          </div>
        )}
        <div className="sm:col-span-3">{check("active", "Rubrique active", "Une rubrique inactive n'est plus proposée ni calculée.")}</div>
        <Field label="Notes" className="sm:col-span-3">
          {(id) => <Textarea id={id} value={v.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} maxLength={500} />}
        </Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Employeurs */

type Employer = {
  id: string;
  structure: Structure;
  legalName: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  taxNumber: string | null;
  tradeRegister: string | null;
  cnpsNumber: string | null;
  bankName: string | null;
  bankAccount: string | null;
  establishments: string | null;
  atRate: number;
  signatoryName: string | null;
  signatoryTitle: string | null;
  matriculePrefix: string;
  nextMatricule: number;
  transferOrder: TransferSettings | null;
  letterhead: { fileName: string; updatedAt: string } | null;
};

const TRANSFER_FIELDS: [Exclude<keyof TransferSettings, "signatories" | "layout">, string, string][] = [
  ["bankAddressee", "Destinataire à la banque", "A MONSIEUR LE DIRECTEUR GENERAL\nDE …"],
  ["bankAddress", "Adresse de la banque", "BP : … - Ville (Pays)\nTél. : …"],
  ["attention", "À l'attention de", "Chef d'Agence …"],
  ["greeting", "Formule d'appel", "Monsieur le Chef d'Agence"],
  ["refPrefix", "Début de la référence", "DG/XX (donne DG/XX/001/2026)"],
];

const EMPLOYER_FIELDS: [keyof Employer, string, string?][] = [
  ["legalName", "Raison sociale"],
  ["address", "Adresse"],
  ["city", "Ville"],
  ["phone", "Téléphone"],
  ["email", "E-mail"],
  ["taxNumber", "NIU (contribuable)"],
  ["tradeRegister", "Registre du commerce"],
  ["cnpsNumber", "N° employeur CNPS"],
  ["bankName", "Banque"],
  ["bankAccount", "N° de compte"],
  ["signatoryName", "Signataire des bulletins"],
  ["signatoryTitle", "Fonction du signataire"],
];

function Employers({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [rows, setRows] = useState<Employer[] | null>(null);
  const [editing, setEditing] = useState<Employer | null>(null);
  const load = useCallback(() => {
    api<{ data: Employer[] }>("/api/payroll/employers")
      .then((r) => setRows(r.data))
      .catch((e) => toast.error(errorMessage(e)));
  }, [toast]);
  useEffect(load, [load]);
  if (!rows) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {rows.map((e) => {
        const missing = (["taxNumber", "cnpsNumber", "bankAccount", "signatoryName"] as const).filter((k) => !e[k]);
        return (
          <Card key={e.id}>
            <CardHeader
              title={e.legalName}
              icon={<StructureBadge value={e.structure} />}
              actions={
                can(me.access, e.structure, "settings") && (
                  <Button size="sm" variant="secondary" onClick={() => setEditing(e)}>
                    <Pencil className="h-4 w-4" /> Modifier
                  </Button>
                )
              }
            />
            <CardBody>
              <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                {EMPLOYER_FIELDS.slice(1).map(([k, l]) => (
                  <div key={k}>
                    <dt className="text-xs text-slate-500">{l}</dt>
                    <dd className={cn(!e[k] && "text-slate-400")}>{(e[k] as string) || "—"}</dd>
                  </div>
                ))}
                <div>
                  <dt className="text-xs text-slate-500">Taux accidents du travail</dt>
                  <dd>{e.atRate} %</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Matricules paie</dt>
                  <dd className="font-mono">
                    {e.matriculePrefix}-{String(e.nextMatricule).padStart(3, "0")} (prochain)
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-sm text-slate-600">
                Papier à en-tête des ordres de virement : {e.letterhead ? <strong className="font-medium text-slate-900">{e.letterhead.fileName}</strong> : "aucun"}
              </p>
              {missing.length > 0 && <p className="mt-3 text-xs text-amber-700">À compléter avant la première paie : {missing.map((k) => EMPLOYER_FIELDS.find(([f]) => f === k)?.[1]).join(", ")}.</p>}
            </CardBody>
          </Card>
        );
      })}
      {editing && <EmployerModal employer={editing} onClose={(r) => (setEditing(null), r && load())} />}
    </div>
  );
}

function EmployerModal({ employer, onClose }: { employer: Employer; onClose: (reload: boolean) => void }) {
  const toast = useToast();
  const [v, setV] = useState(employer);
  const [letterhead, setLetterhead] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const transfer = { ...EMPTY_TRANSFER_SETTINGS, ...v.transferOrder };
  const setTransfer = (patch: Partial<TransferSettings>) => setV({ ...v, transferOrder: { ...transfer, ...patch } });
  const setSignatory = (i: number, patch: Partial<TransferSettings["signatories"][number]>) =>
    setTransfer({ signatories: [0, 1].map((k) => ({ ...(transfer.signatories[k] ?? { name: "", title: "" }), ...(k === i && patch) })) });
  const save = async () => {
    setSaving(true);
    try {
      if (letterhead) {
        await api(`/api/payroll/employers/${v.id}/letterhead?name=${encodeURIComponent(letterhead.name)}`, { method: "PUT", body: letterhead });
      }
      const { id, structure: _s, nextMatricule: _n, ...rest } = v;
      await api(`/api/payroll/employers/${id}`, { method: "PATCH", json: rest });
      toast.success("Société mise à jour.");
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
      title={employer.legalName}
      description="Ces informations apparaissent sur les bulletins, les états et les ordres de virement."
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            Annuler
          </Button>
          <Button onClick={save} disabled={saving}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {EMPLOYER_FIELDS.map(([k, l]) => (
          <Field key={k} label={l} required={k === "legalName"}>
            {(id) => <Input id={id} value={(v[k] as string) ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
        <Field label="Taux accidents du travail (%)" hint="Selon la classe de risque notifiée par la CNPS.">
          {(id) => <Input id={id} type="number" step="0.01" value={v.atRate} onChange={(e) => setV({ ...v, atRate: Number(e.target.value) })} />}
        </Field>
        <Field label="Préfixe des matricules paie" hint="Début des matricules : SCPB/LOGI/001/2024. Ne changez pas en cours d'année.">
          {(id) => <Input id={id} value={v.matriculePrefix} onChange={(e) => setV({ ...v, matriculePrefix: e.target.value.toUpperCase() })} maxLength={10} />}
        </Field>
        <Field label="Établissements" hint="Un par ligne : siège, bureaux, sites." className="sm:col-span-2">
          {(id) => <Textarea id={id} value={v.establishments ?? ""} onChange={(e) => setV({ ...v, establishments: e.target.value })} />}
        </Field>
        <h3 className="border-t border-slate-200 pt-4 text-sm font-semibold text-slate-900 sm:col-span-2">Ordre de virement des salaires</h3>
        <Field label="Forme de l'ordre" className="sm:col-span-2">
          {(id) => (
            <Select id={id} value={layoutOf(transfer, employer.structure)} onChange={(e) => setTransfer({ layout: e.target.value as TransferLayout })}>
              {(Object.keys(TRANSFER_LAYOUTS) as TransferLayout[]).map((k) => (
                <option key={k} value={k}>
                  {TRANSFER_LAYOUTS[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {TRANSFER_FIELDS.map(([k, l, example]) => (
          <Field key={k} label={l}>
            {(id) => k === "bankAddressee" || k === "bankAddress" ? <Textarea id={id} rows={3} value={transfer[k]} placeholder={example} onChange={(e) => setTransfer({ [k]: e.target.value })} maxLength={500} /> : <Input id={id} value={transfer[k]} placeholder={example} onChange={(e) => setTransfer({ [k]: e.target.value })} maxLength={200} />}
          </Field>
        ))}
        <div className="hidden sm:block" />
        {[0, 1].map((i) => (
          <div key={i} className="contents">
            <Field label={`Signataire ${i + 1}`} hint={i === 0 && layoutOf(transfer, employer.structure) === "LISTE" ? "Facultatif avec cette forme." : undefined}>
              {(id) => <Input id={id} value={transfer.signatories[i]?.name ?? ""} placeholder="M. NOM Prénom" onChange={(e) => setSignatory(i, { name: e.target.value })} maxLength={200} />}
            </Field>
            <Field label={`Fonction du signataire ${i + 1}`}>
              {(id) => <Input id={id} value={transfer.signatories[i]?.title ?? ""} placeholder="Directeur Général" onChange={(e) => setSignatory(i, { title: e.target.value })} maxLength={200} />}
            </Field>
          </div>
        ))}
        <Field
          label="Papier à en-tête (Word)"
          hint={`${employer.letterhead ? `Actuel : ${employer.letterhead.fileName}. ` : ""}Fichier .docx contenant le repère {{ordre}} à l'endroit où l'ordre commence.`}
          className="sm:col-span-2"
        >
          {(id) => <Input id={id} type="file" accept=".docx" className="h-auto py-2" onChange={(e) => setLetterhead(e.target.files?.[0] ?? null)} />}
        </Field>
      </div>
    </Modal>
  );
}
