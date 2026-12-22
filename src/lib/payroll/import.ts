/** Import initial des salariés depuis Excel (cahier des charges §3.1). */
export const IMPORT_COLUMNS = [
  { key: "structure", header: "Société", hint: "SCPB, AFREXIA…", required: true },
  { key: "lastName", header: "Nom", required: true },
  { key: "firstName", header: "Prénom", required: true },
  { key: "service", header: "Service", required: true },
  { key: "matricule", header: "Matricule pointage", hint: "Si l'employé pointe déjà : son matricule actuel" },
  { key: "gender", header: "Sexe" },
  { key: "birthDate", header: "Date de naissance", date: true },
  { key: "birthPlace", header: "Lieu de naissance" },
  { key: "phone", header: "Téléphone" },
  { key: "address", header: "Adresse" },
  { key: "emergencyName", header: "Contact d'urgence" },
  { key: "emergencyPhone", header: "Téléphone d'urgence" },
  { key: "jobTitle", header: "Fonction" },
  { key: "department", header: "Département" },
  { key: "establishment", header: "Établissement" },
  { key: "managerName", header: "Supérieur hiérarchique" },
  { key: "category", header: "Catégorie" },
  { key: "grade", header: "Échelon" },
  { key: "hireDate", header: "Date d'embauche", date: true },
  { key: "cnpsNumber", header: "N° CNPS" },
  { key: "bankName", header: "Banque" },
  { key: "bankAccount", header: "N° de compte" },
  { key: "paymentMethod", header: "Mode de paiement", hint: "Virement, Chèque ou Espèces" },
  { key: "contractType", header: "Type de contrat", hint: "CDI, CDD, Temporaire, Apprentissage, Autre" },
  { key: "contractStart", header: "Début du contrat", date: true },
  { key: "contractEnd", header: "Fin du contrat", date: true },
  { key: "trialEnd", header: "Fin de période d'essai", date: true },
  { key: "baseSalary", header: "Salaire de base", number: true },
  { key: "sursalaire", header: "Sursalaire", number: true },
] as const;

export type ImportKey = (typeof IMPORT_COLUMNS)[number]["key"];
export type ImportRow = Partial<Record<ImportKey, string>>;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export function headerKey(header: string): ImportKey | null {
  const n = norm(header);
  return IMPORT_COLUMNS.find((c) => norm(c.header) === n)?.key ?? null;
}

const PAYMENT: Record<string, "VIREMENT" | "CHEQUE" | "ESPECES"> = { virement: "VIREMENT", cheque: "CHEQUE", especes: "ESPECES" };
const CONTRACT: Record<string, "CDI" | "CDD" | "TEMPORAIRE" | "APPRENTISSAGE" | "AUTRE"> = {
  cdi: "CDI",
  cdd: "CDD",
  temporaire: "TEMPORAIRE",
  apprentissage: "APPRENTISSAGE",
  autre: "AUTRE",
};
export const parsePayment = (v?: string) => (v ? PAYMENT[norm(v)] : undefined);
export const parseContractType = (v?: string) => (v ? CONTRACT[norm(v)] : undefined);

/** Date Excel (objet Date, nombre de série ou JJ/MM/AAAA) → « AAAA-MM-JJ ». */
export function cellDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return new Date(Math.round((v - 25569) * 86_400_000)).toISOString().slice(0, 10);
  const s = String(v).trim();
  const fr = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (fr) return `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return null;
}
