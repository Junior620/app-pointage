import type { Bracket, PayrollParams, RubricDef } from "./engine";

/**
 * Valeurs initiales de la paie camerounaise, enregistrées en base avec la mention « à valider ».
 * Elles ne servent qu'à remplir la table payroll_parameters à l'activation de la paie : le moteur
 * lit toujours la base (datée), jamais ce fichier. La DAF ou un expert-comptable les confirme
 * dans Paie › Paramètres avant la première vraie paie (cahier des charges §7).
 */

export type ParameterDef = {
  key: string;
  field: keyof PayrollParams;
  label: string;
  unit: "%" | "FCFA" | "jours" | "oui/non" | "barème %" | "barème FCFA";
  value?: number;
  table?: Bracket[];
  source: string;
};

export const PARAMETER_DEFS: ParameterDef[] = [
  { key: "cnps.plafond", field: "cnpsCeiling", label: "Plafond mensuel CNPS", unit: "FCFA", value: 750_000, source: "CNPS, régime général" },
  { key: "cnps.pv.salarie", field: "pvidEmployee", label: "Pension vieillesse, part salariale", unit: "%", value: 4.2, source: "CNPS" },
  { key: "cnps.pv.employeur", field: "pvidEmployer", label: "Pension vieillesse, part patronale", unit: "%", value: 4.2, source: "CNPS" },
  { key: "cnps.pf.employeur", field: "familyAllowance", label: "Prestations familiales (patronal)", unit: "%", value: 7, source: "CNPS, régime général" },
  {
    key: "cnps.at.plafonne",
    field: "atCapped",
    label: "Accidents du travail sur la base plafonnée (1 = oui, 0 = non)",
    unit: "oui/non",
    value: 0,
    source: "CNPS (le taux AT est saisi sur la fiche employeur)",
  },
  { key: "irpp.abattement_frais", field: "irppProfessionalAllowance", label: "IRPP : abattement frais professionnels", unit: "%", value: 30, source: "CGI" },
  { key: "irpp.abattement_annuel", field: "irppAnnualAllowance", label: "IRPP : abattement annuel", unit: "FCFA", value: 500_000, source: "CGI" },
  { key: "irpp.seuil", field: "irppThreshold", label: "IRPP : salaire taxable mensuel exonéré en dessous de", unit: "FCFA", value: 62_000, source: "CGI" },
  {
    key: "irpp.bareme",
    field: "irppTable",
    label: "IRPP : barème annuel",
    unit: "barème %",
    table: [
      { upTo: 2_000_000, rate: 10 },
      { upTo: 3_000_000, rate: 15 },
      { upTo: 5_000_000, rate: 25 },
      { upTo: null, rate: 35 },
    ],
    source: "CGI",
  },
  { key: "cac.taux", field: "cacRate", label: "Centimes additionnels communaux (% de l'IRPP)", unit: "%", value: 10, source: "CGI" },
  { key: "cfc.salarie", field: "cfcEmployee", label: "Crédit foncier, part salariale", unit: "%", value: 1, source: "CGI" },
  { key: "cfc.employeur", field: "cfcEmployer", label: "Crédit foncier, part patronale", unit: "%", value: 1.5, source: "CGI" },
  { key: "fne.employeur", field: "fneEmployer", label: "Fonds national de l'emploi (patronal)", unit: "%", value: 1, source: "CGI" },
  {
    key: "rav.bareme",
    field: "ravTable",
    label: "Redevance audiovisuelle : montant mensuel selon le salaire brut",
    unit: "barème FCFA",
    table: [
      { upTo: 50_000, amount: 0 },
      { upTo: 100_000, amount: 750 },
      { upTo: 200_000, amount: 1_950 },
      { upTo: 300_000, amount: 3_250 },
      { upTo: 400_000, amount: 4_550 },
      { upTo: 500_000, amount: 5_850 },
      { upTo: 600_000, amount: 7_150 },
      { upTo: 700_000, amount: 8_450 },
      { upTo: 800_000, amount: 9_750 },
      { upTo: 900_000, amount: 11_050 },
      { upTo: 1_000_000, amount: 12_350 },
      { upTo: null, amount: 13_000 },
    ],
    source: "CGI",
  },
  {
    key: "tdl.bareme",
    field: "tdlTable",
    label: "Taxe de développement local : montant mensuel selon le salaire de base",
    unit: "barème FCFA",
    table: [
      { upTo: 62_000, amount: 0 },
      { upTo: 75_000, amount: 250 },
      { upTo: 100_000, amount: 500 },
      { upTo: 125_000, amount: 750 },
      { upTo: 150_000, amount: 1_000 },
      { upTo: 200_000, amount: 1_250 },
      { upTo: 250_000, amount: 1_500 },
      { upTo: 300_000, amount: 2_000 },
      { upTo: 500_000, amount: 2_250 },
      { upTo: null, amount: 2_500 },
    ],
    source: "CGCT",
  },
  {
    key: "absence.diviseur",
    field: "absenceDivisor",
    label: "Jours pour le calcul d'une journée d'absence (0 = jours ouvrés du mois)",
    unit: "jours",
    value: 0,
    source: "Pratique de l'entreprise",
  },
];

/** Paramètres qui ne passent pas par le moteur : heures sup et absences non payées. */
export const HS_THRESHOLDS_KEY = "hs.paliers";
export const UNPAID_CODES_KEY = "absence.non_payees";

export const EXTRA_PARAMETER_DEFS = [
  {
    key: HS_THRESHOLDS_KEY,
    label: "Heures sup en semaine : paliers hebdomadaires (heures) et rubrique",
    table: [
      { upTo: 8, rubric: "HS1" },
      { upTo: 16, rubric: "HS2" },
      { upTo: null, rubric: "HS3" },
    ],
    source: "Code du travail, décret sur la durée du travail",
  },
  {
    key: UNPAID_CODES_KEY,
    label: "Jours non rémunérés (codes de présence)",
    table: [{ code: "ABSENCE_INJUSTIFIEE" }, { code: "CONGE_TECHNIQUE" }],
    source: "Pratique de l'entreprise",
  },
] as const;

export const DEFAULT_EFFECTIVE_FROM = "2024-01-01";

type RubricSeed = Omit<RubricDef, "defaultRate" | "defaultAmount" | "base"> & {
  frequency: "FIXE" | "VARIABLE" | "PONCTUELLE";
  base?: RubricDef["base"];
  defaultRate?: number;
  system?: boolean;
  notes?: string;
};

const g = (code: string, name: string, sortOrder: number, extra: Partial<RubricSeed> = {}): RubricSeed => ({
  code,
  name,
  kind: "GAIN",
  calcMode: "AMOUNT",
  frequency: "FIXE",
  inGross: true,
  taxable: true,
  cnps: true,
  cashPaid: true,
  sortOrder,
  ...extra,
});
const d = (code: string, name: string, sortOrder: number, extra: Partial<RubricSeed> = {}): RubricSeed => ({
  code,
  name,
  kind: "DEDUCTION",
  calcMode: "AMOUNT",
  frequency: "VARIABLE",
  inGross: false,
  taxable: false,
  cnps: false,
  cashPaid: true,
  sortOrder,
  ...extra,
});

/** Codes des rubriques utilisées directement par le moteur. */
export const SYSTEM_RUBRICS = { base: "SB", sursalaire: "SURSAL", absence: "ABS", loan: "PRET" } as const;

export const DEFAULT_RUBRICS: RubricSeed[] = [
  g("SB", "Salaire de base", 10, { system: true }),
  g("SURSAL", "Sursalaire", 20, { system: true }),
  g("ABS", "Absences non rémunérées", 30, { system: true, frequency: "VARIABLE" }),
  g("HS1", "Heures sup. +20 %", 40, { system: true, calcMode: "HOURS", defaultRate: 1.2, frequency: "VARIABLE" }),
  g("HS2", "Heures sup. +30 %", 41, { system: true, calcMode: "HOURS", defaultRate: 1.3, frequency: "VARIABLE" }),
  g("HS3", "Heures sup. +40 %", 42, { system: true, calcMode: "HOURS", defaultRate: 1.4, frequency: "VARIABLE" }),
  g("HS4", "Heures sup. repos et fériés +50 %", 43, { system: true, calcMode: "HOURS", defaultRate: 1.5, frequency: "VARIABLE" }),
  g("ANC", "Prime d'ancienneté", 50, { calcMode: "RATE", base: "BASE_SALARY" }),
  g("RESP", "Indemnité de responsabilité", 55),
  g("ASTR", "Prime d'astreinte", 56),
  g("CAISSE", "Prime de caisse ou de billetage", 57),
  g("RISQUE", "Prime de risque et de sécurité", 58),
  g("SUJET", "Prime de sujétion", 59),
  g("PANIER", "Prime de panier", 67, { taxable: false, cnps: false, notes: "Traitée comme un remboursement de frais (non imposable, hors CNPS) : à confirmer par la DAF, surtout au-delà d'un montant raisonnable." }),
  g("OUTIL", "Prime d'outillage", 68, { taxable: false, cnps: false, notes: "Traitée comme un remboursement de frais (non imposable, hors CNPS) : à confirmer par la DAF." }),
  g("SALIS", "Indemnité de salissure", 69, { taxable: false, cnps: false, notes: "Traitée comme un remboursement de frais (non imposable, hors CNPS) : à confirmer par la DAF." }),
  g("LOGT", "Indemnité de logement", 60, { taxable: false, cnps: false, notes: "Part imposable : rubrique AVN_LOGT" }),
  g("REPRES", "Indemnité de représentation", 62, { taxable: false, cnps: false }),
  g("TRANSP", "Indemnité de transport", 64, { taxable: false, cnps: false }),
  g("AUTIND", "Autre indemnité contractuelle", 66),
  g("BONUS", "Bonus de performance", 70, { frequency: "VARIABLE" }),
  g("PRIMEX", "Prime exceptionnelle ou gratification", 72, { frequency: "PONCTUELLE" }),
  g("INDPON", "Indemnité ponctuelle", 74, { frequency: "PONCTUELLE" }),
  g("AVN_LOGT", "Avantage en nature (logement)", 80, {
    calcMode: "RATE",
    base: "TAXABLE_CASH",
    defaultRate: 15,
    inGross: false,
    cnps: false,
    cashPaid: false,
    notes: "Part imposable du logement : 15 % des gains imposables en numéraire",
  }),
  g("FRAIS", "Remboursement de frais professionnels", 90, {
    frequency: "PONCTUELLE",
    inGross: false,
    taxable: false,
    cnps: false,
    notes: "Versé avec le net, hors salaire",
  }),
  d("AVANCE", "Avance ou acompte", 200),
  d("PRET", "Remboursement de prêt", 210, { system: true }),
  d("RETENUE", "Retenue diverse", 220),
];
