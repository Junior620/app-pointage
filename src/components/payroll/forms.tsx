"use client";

import { Field, Input, Select } from "@/components/ui/Field";
import { CNPS_STATUS_LABELS, CONTRACT_TYPE_LABELS, PAYMENT_METHOD_LABELS, SITUATION_LABELS } from "@/lib/payroll/labels";

export type ProfileValues = Record<
  | "gender"
  | "birthDate"
  | "birthPlace"
  | "nationality"
  | "idNumber"
  | "address"
  | "phone"
  | "email"
  | "emergencyName"
  | "emergencyPhone"
  | "jobTitle"
  | "department"
  | "establishment"
  | "managerId"
  | "category"
  | "grade"
  | "hireDate"
  | "cnpsNumber"
  | "cnpsStatus"
  | "bankName"
  | "bankAccount"
  | "paymentMethod"
  | "situation"
  | "exitDate",
  string
>;

export const EMPTY_PROFILE: ProfileValues = {
  gender: "",
  birthDate: "",
  birthPlace: "",
  nationality: "Camerounaise",
  idNumber: "",
  address: "",
  phone: "",
  email: "",
  emergencyName: "",
  emergencyPhone: "",
  jobTitle: "",
  department: "",
  establishment: "",
  managerId: "",
  category: "",
  grade: "",
  hireDate: "",
  cnpsNumber: "",
  cnpsStatus: "EN_COURS",
  bankName: "",
  bankAccount: "",
  paymentMethod: "VIREMENT",
  situation: "ACTIF",
  exitDate: "",
};

export function profileFromApi(p: Record<string, unknown>): ProfileValues {
  const out = { ...EMPTY_PROFILE };
  for (const k of Object.keys(out) as (keyof ProfileValues)[]) {
    const v = p[k];
    out[k] = v == null ? "" : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : String(v);
  }
  return out;
}

export type ContractValues = {
  type: string;
  startDate: string;
  endDate: string;
  trialEndDate: string;
  jobTitle: string;
  category: string;
  grade: string;
  baseSalary: string;
  sursalaire: string;
  weeklyHours: string;
  reason: string;
};

export const EMPTY_CONTRACT: ContractValues = {
  type: "CDI",
  startDate: "",
  endDate: "",
  trialEndDate: "",
  jobTitle: "",
  category: "",
  grade: "",
  baseSalary: "",
  sursalaire: "0",
  weeklyHours: "40",
  reason: "",
};

type Setter<T> = (patch: Partial<T>) => void;

function Text({ label, value, onChange, type = "text", required, hint, className }: { label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; hint?: string; className?: string }) {
  return (
    <Field label={label} required={required} hint={hint} className={className}>
      {(id) => <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} required={required} inputMode={type === "number" ? "numeric" : undefined} />}
    </Field>
  );
}

function Choice({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Record<string, string> }) {
  return (
    <Field label={label}>
      {(id) => (
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {Object.entries(options).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/** Dossier individuel (cahier des charges §3.1) : identité, coordonnées, emploi, CNPS, banque, situation. */
export function ProfileFields({ v, set, managers = [] }: { v: ProfileValues; set: Setter<ProfileValues>; managers?: { id: string; firstName: string; lastName: string }[] }) {
  return (
    <div className="space-y-5">
      <Section title="Identité">
        <Choice label="Sexe" value={v.gender} onChange={(gender) => set({ gender })} options={{ "": "—", F: "Féminin", M: "Masculin" }} />
        <Text label="Nationalité" value={v.nationality} onChange={(nationality) => set({ nationality })} />
        <Text label="Date de naissance" type="date" value={v.birthDate} onChange={(birthDate) => set({ birthDate })} />
        <Text label="Lieu de naissance" value={v.birthPlace} onChange={(birthPlace) => set({ birthPlace })} />
        <Text label="N° de pièce d'identité" value={v.idNumber} onChange={(idNumber) => set({ idNumber })} />
      </Section>
      <Section title="Coordonnées">
        <Text label="Téléphone" type="tel" value={v.phone} onChange={(phone) => set({ phone })} />
        <Text label="E-mail" type="email" value={v.email} onChange={(email) => set({ email })} />
        <Text label="Adresse" value={v.address} onChange={(address) => set({ address })} className="sm:col-span-2" />
        <Text label="Personne à contacter en cas d'urgence" value={v.emergencyName} onChange={(emergencyName) => set({ emergencyName })} />
        <Text label="Son téléphone" type="tel" value={v.emergencyPhone} onChange={(emergencyPhone) => set({ emergencyPhone })} />
      </Section>
      <Section title="Emploi">
        <Text label="Fonction" value={v.jobTitle} onChange={(jobTitle) => set({ jobTitle })} />
        <Text label="Département" value={v.department} onChange={(department) => set({ department })} />
        <Text label="Établissement" value={v.establishment} onChange={(establishment) => set({ establishment })} hint="Siège, bureau, site de production…" />
        <Field label="Supérieur hiérarchique">
          {(id) => (
            <Select id={id} value={v.managerId} onChange={(e) => set({ managerId: e.target.value })}>
              <option value="">—</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.lastName} {m.firstName}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Text label="Catégorie" value={v.category} onChange={(category) => set({ category })} />
        <Text label="Échelon" value={v.grade} onChange={(grade) => set({ grade })} />
        <Text label="Date d'embauche" type="date" value={v.hireDate} onChange={(hireDate) => set({ hireDate })} />
        <Choice label="Situation" value={v.situation} onChange={(situation) => set({ situation })} options={SITUATION_LABELS} />
        {v.situation === "SORTI" && <Text label="Date de sortie" type="date" value={v.exitDate} onChange={(exitDate) => set({ exitDate })} required />}
      </Section>
      <Section title="CNPS et paiement">
        <Text label="N° d'assuré CNPS" value={v.cnpsNumber} onChange={(cnpsNumber) => set({ cnpsNumber })} />
        <Choice label="Statut d'immatriculation" value={v.cnpsStatus} onChange={(cnpsStatus) => set({ cnpsStatus })} options={CNPS_STATUS_LABELS} />
        <Choice label="Mode de paiement" value={v.paymentMethod} onChange={(paymentMethod) => set({ paymentMethod })} options={PAYMENT_METHOD_LABELS} />
        <Text label="Banque" value={v.bankName} onChange={(bankName) => set({ bankName })} />
        <Text label="N° de compte (RIB)" value={v.bankAccount} onChange={(bankAccount) => set({ bankAccount })} className="sm:col-span-2" />
      </Section>
    </div>
  );
}

/** Contrat ou avenant : type, dates, poste, rémunération de base. */
export function ContractFields({ v, set, amendment = false }: { v: ContractValues; set: Setter<ContractValues>; amendment?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Choice label="Type de contrat" value={v.type} onChange={(type) => set({ type })} options={CONTRACT_TYPE_LABELS} />
      <Text label={amendment ? "Date d'effet" : "Début du contrat"} type="date" value={v.startDate} onChange={(startDate) => set({ startDate })} required />
      <Text label="Fin du contrat" type="date" value={v.endDate} onChange={(endDate) => set({ endDate })} hint="Vide pour un CDI" />
      <Text label="Fin de la période d'essai" type="date" value={v.trialEndDate} onChange={(trialEndDate) => set({ trialEndDate })} />
      <Text label="Poste" value={v.jobTitle} onChange={(jobTitle) => set({ jobTitle })} />
      <div className="grid grid-cols-2 gap-3">
        <Text label="Catégorie" value={v.category} onChange={(category) => set({ category })} />
        <Text label="Échelon" value={v.grade} onChange={(grade) => set({ grade })} />
      </div>
      <Text label="Salaire de base (FCFA)" type="number" value={v.baseSalary} onChange={(baseSalary) => set({ baseSalary })} required />
      <Text label="Sursalaire (FCFA)" type="number" value={v.sursalaire} onChange={(sursalaire) => set({ sursalaire })} />
      <Text label="Heures par semaine" type="number" value={v.weeklyHours} onChange={(weeklyHours) => set({ weeklyHours })} hint="Sert au taux horaire des heures sup" />
      {amendment && <Text label="Motif de l'avenant" value={v.reason} onChange={(reason) => set({ reason })} hint="Promotion, changement de poste, augmentation…" />}
    </div>
  );
}

export function contractPayload(v: ContractValues, isAmendment = false) {
  return {
    ...v,
    isAmendment,
    baseSalary: Number(v.baseSalary || 0),
    sursalaire: Number(v.sursalaire || 0),
    weeklyHours: Number(v.weeklyHours || 40),
  };
}
