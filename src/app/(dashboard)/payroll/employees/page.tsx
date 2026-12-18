"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Contact, FileSpreadsheet, Plus, Search, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { StructureBadge } from "@/components/ui/StatusBadge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { FilterBar, FilterField } from "@/components/ui/FilterBar";
import { Table, THead, Th, Tr, Td, TableSkeletonRows, TableMessageRow } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { PayrollGuard } from "@/components/payroll/PayrollGuard";
import { api, errorMessage, type PayrollMe } from "@/components/payroll/use-payroll";
import { ContractFields, EMPTY_CONTRACT, EMPTY_PROFILE, ProfileFields, contractPayload, type ContractValues, type ProfileValues } from "@/components/payroll/forms";
import { useDebouncedCommit, useUrlFilters } from "@/lib/use-url-filters";
import { CONTRACT_TYPE_LABELS, SITUATION_LABELS, fmtMoney } from "@/lib/payroll/labels";
import { structuresWith } from "@/lib/payroll/rights";

type Row = {
  id: string;
  firstName: string;
  lastName: string;
  matricule: string;
  service: string;
  structure: string;
  clocksIn: boolean;
  payrollProfile: { payrollMatricule: string; jobTitle: string | null; department: string | null; situation: keyof typeof SITUATION_LABELS; cnpsStatus: string; bankAccount: string | null };
  contract: { type: keyof typeof CONTRACT_TYPE_LABELS; baseSalary: number; sursalaire: number; endDate: string | null } | null;
};

export default function PayrollEmployeesPage() {
  return (
    <Suspense fallback={null}>
      <PayrollGuard>{(me) => <Content me={me} />}</PayrollGuard>
    </Suspense>
  );
}

function Content({ me }: { me: PayrollMe }) {
  const toast = useToast();
  const [filters, setFilters] = useUrlFilters({ q: "", structure: "", situation: "ACTIF" });
  const [search, setSearch] = useState(filters.q);
  const commit = useDebouncedCommit((q) => setFilters({ q }));
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const editable = structuresWith(me.access, "edit");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ situation: filters.situation || "all" });
      if (filters.q) p.set("q", filters.q);
      if (filters.structure) p.set("structure", filters.structure);
      const res = await api<{ data: Row[] }>(`/api/payroll/employees?${p}`);
      setRows(res.data);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [filters.q, filters.structure, filters.situation, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dossiers salariés"
        description="Dossier paie de chaque salarié : matricule par société, contrat, rémunération, CNPS et banque."
        actions={
          editable.length > 0 && (
            <>
              <Button variant="secondary" onClick={() => setImporting(true)}>
                <Upload className="h-4 w-4" />
                Importer (Excel)
              </Button>
              <Button onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" />
                Nouveau dossier
              </Button>
            </>
          )
        }
      />

      <FilterBar>
        <FilterField label="Recherche" className="sm:col-span-2 lg:min-w-[260px] lg:flex-1">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="search"
              placeholder="Nom ou matricule…"
              className="pl-9"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                commit(e.target.value);
              }}
            />
          </div>
        </FilterField>
        {me.employers.length > 1 && (
          <FilterField label="Société">
            <Select value={filters.structure} onChange={(e) => setFilters({ structure: e.target.value })}>
              <option value="">Toutes</option>
              {me.employers.map((e) => (
                <option key={e.structure} value={e.structure}>
                  {e.legalName}
                </option>
              ))}
            </Select>
          </FilterField>
        )}
        <FilterField label="Situation">
          <Select value={filters.situation} onChange={(e) => setFilters({ situation: e.target.value })}>
            <option value="all">Toutes</option>
            {Object.entries(SITUATION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </FilterField>
      </FilterBar>

      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <Th>Salarié</Th>
              <Th>Matricule paie</Th>
              <Th>Fonction · département</Th>
              <Th>Contrat</Th>
              <Th align="right">Salaire de base</Th>
              <Th>Dossier</Th>
            </tr>
          </THead>
          <tbody>
            {loading ? (
              <TableSkeletonRows cols={6} />
            ) : rows.length === 0 ? (
              <TableMessageRow cols={6}>
                <EmptyState
                  icon={Contact}
                  title="Aucun dossier paie"
                  description="Ouvrez un dossier pour un employé qui pointe déjà, saisissez un nouveau salarié, ou importez la liste depuis Excel."
                />
              </TableMessageRow>
            ) : (
              rows.map((r) => {
                const missing = [!r.contract && "contrat", r.payrollProfile.cnpsStatus !== "IMMATRICULE" && "CNPS", !r.payrollProfile.bankAccount && "banque"].filter(Boolean);
                return (
                  <Tr key={r.id}>
                    <Td>
                      <Link href={`/payroll/employees/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                        {r.lastName} {r.firstName}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <StructureBadge value={r.structure} />
                        {!r.clocksIn && <Badge tone="neutral">Sans pointage</Badge>}
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">{r.payrollProfile.payrollMatricule}</Td>
                    <Td>
                      <p>{r.payrollProfile.jobTitle ?? "—"}</p>
                      <p className="text-xs text-slate-500">{r.payrollProfile.department ?? r.service}</p>
                    </Td>
                    <Td>
                      {r.contract ? CONTRACT_TYPE_LABELS[r.contract.type] : <span className="text-slate-400">—</span>}
                      {r.contract?.endDate && <p className="text-xs text-slate-500">jusqu&apos;au {r.contract.endDate.slice(0, 10).split("-").reverse().join("/")}</p>}
                    </Td>
                    <Td align="right" className="tabular-nums">
                      {r.contract ? fmtMoney(r.contract.baseSalary) : "—"}
                    </Td>
                    <Td>
                      <Badge tone={r.payrollProfile.situation === "ACTIF" ? "success" : r.payrollProfile.situation === "SORTI" ? "neutral" : "warning"}>{SITUATION_LABELS[r.payrollProfile.situation]}</Badge>
                      {missing.length > 0 && <p className="mt-1 text-xs text-amber-700">À compléter : {missing.join(", ")}</p>}
                    </Td>
                  </Tr>
                );
              })
            )}
          </tbody>
        </Table>
      </Card>

      {creating && <CreateModal me={me} onClose={() => setCreating(false)} />}
      {importing && (
        <ImportModal
          onClose={() => {
            setImporting(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

type Candidate = { id: string; firstName: string; lastName: string; matricule: string; service: string; structure: string };

function CreateModal({ me, onClose }: { me: PayrollMe; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const structures = structuresWith(me.access, "edit");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [structure, setStructure] = useState<string>(structures[0] ?? "");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [employeeId, setEmployeeId] = useState("");
  const [person, setPerson] = useState({ firstName: "", lastName: "", service: "" });
  const [profile, setProfile] = useState<ProfileValues>(EMPTY_PROFILE);
  const [contract, setContract] = useState<ContractValues>(EMPTY_CONTRACT);
  const [withContract, setWithContract] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!structure) return;
    api<{ data: Candidate[] }>(`/api/payroll/employees?candidats=1&structure=${structure}`)
      .then((r) => setCandidates(r.data))
      .catch(() => setCandidates([]));
  }, [structure]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<{ data: { employeeId: string; payrollMatricule: string } }>("/api/payroll/employees", {
        method: "POST",
        json: {
          ...(mode === "existing" ? { employeeId } : { employee: { ...person, structure } }),
          profile: { ...profile, hireDate: profile.hireDate || contract.startDate },
          contract: withContract ? contractPayload(contract) : null,
        },
      });
      toast.success(`Dossier ouvert : matricule paie ${res.data.payrollMatricule}.`);
      router.push(`/payroll/employees/${res.data.employeeId}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Nouveau dossier paie"
      description="Matricule paie attribué automatiquement : société/département/numéro d’ordre/année d’embauche (ex. SCPB/LOGI/001/2024). Renseignez le département et la date d’embauche."
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="payroll-create" disabled={saving || (mode === "existing" && !employeeId)}>
            {saving ? "Enregistrement…" : "Ouvrir le dossier"}
          </Button>
        </>
      }
    >
      <form id="payroll-create" onSubmit={submit} className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Société (employeur)" required>
            {(id) => (
              <Select id={id} value={structure} onChange={(e) => setStructure(e.target.value)}>
                {me.employers
                  .filter((x) => structures.includes(x.structure))
                  .map((x) => (
                    <option key={x.structure} value={x.structure}>
                      {x.legalName} (matricules {x.matriculePrefix}/…)
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <div className="flex items-end gap-2">
            {(["existing", "new"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={buttonClasses({ variant: mode === m ? "primary" : "secondary", size: "sm" })}
              >
                {m === "existing" ? "Employé qui pointe déjà" : "Nouveau salarié (sans pointage)"}
              </button>
            ))}
          </div>
        </div>

        {mode === "existing" ? (
          <Field label="Employé" required hint={candidates.length === 0 ? "Tous les employés de cette société ont déjà un dossier paie." : "Il garde son pointage WhatsApp, rien ne change de ce côté."}>
            {(id) => (
              <Select id={id} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
                <option value="">Choisir…</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.lastName} {c.firstName} · {c.matricule} · {c.service}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nom" required>
              {(id) => <Input id={id} value={person.lastName} onChange={(e) => setPerson({ ...person, lastName: e.target.value })} required />}
            </Field>
            <Field label="Prénom" required>
              {(id) => <Input id={id} value={person.firstName} onChange={(e) => setPerson({ ...person, firstName: e.target.value })} required />}
            </Field>
            <Field label="Service" required>
              {(id) => <Input id={id} value={person.service} onChange={(e) => setPerson({ ...person, service: e.target.value })} required />}
            </Field>
            <p className="text-xs text-slate-500 sm:col-span-3">Créé « sans pointage » : il n&apos;apparaît pas dans les statistiques de présence WhatsApp. Ses présences se saisissent dans Présences paie.</p>
          </div>
        )}

        <ProfileFields v={profile} set={(p) => setProfile({ ...profile, ...p })} />

        <fieldset className="space-y-3">
          <legend className="mb-1 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Contrat
            <label className="flex items-center gap-1.5 font-normal normal-case tracking-normal text-slate-600">
              <input type="checkbox" checked={withContract} onChange={(e) => setWithContract(e.target.checked)} /> saisir maintenant
            </label>
          </legend>
          {withContract && <ContractFields v={contract} set={(c) => setContract({ ...contract, ...c })} />}
        </fieldset>
      </form>
    </Modal>
  );
}

type ImportLine = { row: number; name: string; status: "created" | "linked" | "skipped" | "error"; message?: string; payrollMatricule?: string };

function ImportModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<{ dryRun: boolean; report: ImportLine[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/payroll/import${dryRun ? "?verifier=1" : ""}`, { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setReport(json);
      if (!dryRun) toast.success("Import terminé.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const errors = report?.report.filter((r) => r.status === "error").length ?? 0;
  const label = { created: "Nouveau salarié", linked: "Employé existant", skipped: "Ignoré", error: "Erreur" } as const;

  return (
    <Modal
      open
      onClose={onClose}
      title="Importer les salariés depuis Excel"
      description="Vérifiez d'abord le fichier : rien n'est enregistré tant que vous n'avez pas confirmé l'import."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
          <Button variant="secondary" disabled={!file || busy} onClick={() => send(true)}>
            Vérifier
          </Button>
          <Button disabled={!file || busy || !report?.dryRun || errors > 0} onClick={() => send(false)}>
            Importer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <a href="/api/payroll/import" className={buttonClasses({ variant: "secondary", size: "sm" })}>
          <FileSpreadsheet className="h-4 w-4" />
          Télécharger le modèle Excel
        </a>
        <Input
          type="file"
          accept=".xlsx"
          className="py-2"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setReport(null);
          }}
        />
        {report && (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <tbody>
                {report.report.map((r) => (
                  <tr key={r.row} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-1.5 text-slate-500">L{r.row}</td>
                    <td className="px-3 py-1.5">{r.name}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={r.status === "error" ? "danger" : r.status === "skipped" ? "neutral" : "success"}>{label[r.status]}</Badge>
                    </td>
                    <td className="px-3 py-1.5 text-xs text-slate-600">{r.message ?? r.payrollMatricule ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {report?.dryRun && errors > 0 && <p className="text-sm text-red-700">Corrigez les {errors} ligne(s) en erreur dans le fichier, puis vérifiez à nouveau.</p>}
      </div>
    </Modal>
  );
}
