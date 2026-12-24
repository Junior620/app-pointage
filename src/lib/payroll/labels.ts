/** Libellés et règles d'affichage de l'espace Paie (utilisables côté client). */
import type {
  PayrollCnpsStatus,
  PayrollContractType,
  PayrollDayCode,
  PayrollPaymentMethod,
  PayrollPeriodStatus,
  PayrollRole,
  PayrollSituation,
} from "@prisma/client";

export const PAYROLL_ROLE_LABELS: Record<PayrollRole, string> = {
  GESTIONNAIRE: "Gestionnaire de paie (RH)",
  ADMIN_FONCTIONNEL: "Administrateur fonctionnel RH",
  DAF: "DAF / Comptabilité",
  DG: "Direction Générale",
  LECTURE: "Consultation",
};

export const PERIOD_STATUS_LABELS: Record<PayrollPeriodStatus, string> = {
  PREPARATION: "En préparation",
  CONTROLE_RH: "En attente de contrôle RH",
  VERIFICATION_DAF: "En attente de vérification DAF",
  VALIDATION_DG: "En attente de validation DG",
  VALIDEE: "Validée",
  CLOTUREE: "Clôturée",
};

/**
 * L'étape « validation DG » n'existe plus : une paie qui y attendait encore revient à la vérification
 * DAF. Le libellé reste pour l'historique du circuit.
 */
export function currentStep(status: PayrollPeriodStatus): PayrollPeriodStatus {
  return status === "VALIDATION_DG" ? "VERIFICATION_DAF" : status;
}

/** Étapes de validation en cours : la RH peut encore reprendre la paie (rien n'est définitif). */
export const IN_REVIEW: PayrollPeriodStatus[] = ["CONTROLE_RH", "VERIFICATION_DAF", "VALIDATION_DG"];

export const PERIOD_STATUS_ORDER: PayrollPeriodStatus[] = [
  "PREPARATION",
  "CONTROLE_RH",
  "VERIFICATION_DAF",
  "VALIDEE",
  "CLOTUREE",
];

export const CONTRACT_TYPE_LABELS: Record<PayrollContractType, string> = {
  CDI: "CDI",
  CDD: "CDD",
  TEMPORAIRE: "Temporaire",
  APPRENTISSAGE: "Apprentissage",
  AUTRE: "Autre",
};

export const SITUATION_LABELS: Record<PayrollSituation, string> = {
  ACTIF: "Actif",
  SUSPENDU: "Suspendu",
  CONGE: "En congé",
  SORTI: "Sorti des effectifs",
};

export const CNPS_STATUS_LABELS: Record<PayrollCnpsStatus, string> = {
  IMMATRICULE: "Immatriculé",
  EN_COURS: "Immatriculation en cours",
  NON_IMMATRICULE: "Non immatriculé",
};

export const PAYMENT_METHOD_LABELS: Record<PayrollPaymentMethod, string> = {
  VIREMENT: "Virement",
  CHEQUE: "Chèque",
  ESPECES: "Espèces",
};

/** Codes de la grille de présence : libellé, abréviation de la case, couleur. */
export const DAY_CODES: Record<PayrollDayCode, { label: string; short: string; className: string }> = {
  PRESENT: { label: "Présent", short: "P", className: "bg-emerald-50 text-emerald-700" },
  RETARD: { label: "Retard", short: "R", className: "bg-amber-50 text-amber-800" },
  DEPART_ANTICIPE: { label: "Départ anticipé", short: "DA", className: "bg-amber-50 text-amber-800" },
  ABSENCE_JUSTIFIEE: { label: "Absence justifiée", short: "AJ", className: "bg-sky-50 text-sky-700" },
  ABSENCE_INJUSTIFIEE: { label: "Absence injustifiée", short: "AI", className: "bg-red-100 text-red-700" },
  PERMISSION: { label: "Permission", short: "PE", className: "bg-sky-50 text-sky-700" },
  CONGE_ANNUEL: { label: "Congé annuel", short: "CA", className: "bg-violet-50 text-violet-700" },
  CONGE_MALADIE: { label: "Congé maladie", short: "CM", className: "bg-violet-50 text-violet-700" },
  CONGE_TECHNIQUE: { label: "Congé technique", short: "CT", className: "bg-orange-100 text-orange-800" },
  MISSION: { label: "Mission", short: "M", className: "bg-indigo-50 text-indigo-700" },
  FERIE: { label: "Jour férié", short: "F", className: "bg-slate-100 text-slate-500" },
  REPOS: { label: "Repos", short: "–", className: "bg-slate-50 text-slate-400" },
};

export const DAY_CODE_ORDER = Object.keys(DAY_CODES) as PayrollDayCode[];

export const RUBRIC_KIND_LABELS = { GAIN: "Gain", DEDUCTION: "Retenue", EMPLOYER: "Charge patronale", INFO: "Information" } as const;
export const RUBRIC_FREQUENCY_LABELS = { FIXE: "Fixe", VARIABLE: "Variable", PONCTUELLE: "Ponctuelle" } as const;
export const CALC_MODE_LABELS = { AMOUNT: "Montant", RATE: "Taux × base", HOURS: "Heures × taux horaire" } as const;
export const RUBRIC_BASE_LABELS = {
  BASE_SALARY: "Salaire de base",
  BASE_SURSALAIRE: "Salaire de base + sursalaire",
  TAXABLE_CASH: "Gains imposables en numéraire",
  GROSS_CASH: "Total des gains en numéraire",
} as const;

export function fmtMoney(n: number | null | undefined): string {
  if (n == null) return "";
  return Math.round(n).toLocaleString("fr-FR").replace(/[  ]/g, " ");
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2026-12 » → « décembre 2026 » */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1] ?? "?"} ${y}`;
}

export function currentMonthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Retenues salariales et charges patronales légales, dans l'ordre des états (cahier des charges §3.6). */
export const DEDUCTION_CODES = ["CNPS_PV", "IRPP", "CAC", "CFC", "RAV", "TDL"] as const;
export const EMPLOYER_CODES = ["CNPS_PF", "CNPS_PV_EMP", "CNPS_AT", "CFC_EMP", "FNE"] as const;
export const LEGAL_LINE_LABELS: Record<string, string> = {
  CNPS_PV: "CNPS pension (salarié)",
  IRPP: "IRPP",
  CAC: "CAC",
  CFC: "Crédit foncier (salarié)",
  RAV: "Redevance audiovisuelle",
  TDL: "Taxe de développement local",
  CNPS_PF: "Prestations familiales",
  CNPS_PV_EMP: "Pension vieillesse (patronal)",
  CNPS_AT: "Accidents du travail",
  CFC_EMP: "Crédit foncier (patronal)",
  FNE: "FNE",
};

/** « Retenue diverse » se saisit au choix en montant ou en % du salaire de base. */
export const acceptsPercent = (rubric: { code: string; calcMode: string } | undefined) => rubric?.code === "RETENUE" && rubric.calcMode === "AMOUNT";
