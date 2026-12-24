import { z } from "zod";

const optStr = z.string().trim().nullish();
const optDate = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Date invalide")
  .nullish();

export const profileSchema = z.object({
  gender: optStr,
  birthDate: optDate,
  birthPlace: optStr,
  nationality: optStr,
  idNumber: optStr,
  address: optStr,
  phone: optStr,
  email: optStr,
  emergencyName: optStr,
  emergencyPhone: optStr,
  jobTitle: optStr,
  department: optStr,
  establishment: optStr,
  managerName: optStr,
  category: optStr,
  grade: optStr,
  hireDate: optDate,
  cnpsNumber: optStr,
  cnpsStatus: z.enum(["IMMATRICULE", "EN_COURS", "NON_IMMATRICULE"]).optional(),
  bankName: optStr,
  bankAccount: optStr,
  paymentMethod: z.enum(["VIREMENT", "CHEQUE", "ESPECES"]).optional(),
  situation: z.enum(["ACTIF", "SUSPENDU", "CONGE", "SORTI"]).optional(),
  exitDate: optDate,
});
export type ProfileInput = z.infer<typeof profileSchema>;

export const contractSchema = z.object({
  type: z.enum(["CDI", "CDD", "TEMPORAIRE", "APPRENTISSAGE", "AUTRE"]),
  isAmendment: z.boolean().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date de début requise"),
  endDate: optDate,
  trialEndDate: optDate,
  jobTitle: optStr,
  category: optStr,
  grade: optStr,
  baseSalary: z.coerce.number().int("Salaire en FCFA entiers").min(0),
  sursalaire: z.coerce.number().int().min(0).optional(),
  weeklyHours: z.coerce.number().min(1).max(80).optional(),
  reason: optStr,
});
export type ContractInput = z.infer<typeof contractSchema>;

const DATE_FIELDS = ["birthDate", "hireDate", "exitDate", "startDate", "endDate", "trialEndDate", "validFrom", "validTo"] as const;

/** Chaînes vides → null, dates « AAAA-MM-JJ » → Date UTC. */
export function toDbFields<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if (typeof v === "string" && v.trim() === "") out[k] = null;
    else if ((DATE_FIELDS as readonly string[]).includes(k) && typeof v === "string") out[k] = new Date(`${v}T00:00:00.000Z`);
    else out[k] = v;
  }
  return out;
}

export const itemSchema = z.object({
  rubricId: z.string().min(1, "Choisissez une rubrique"),
  amount: z.coerce.number().int().nullish(),
  rate: z.coerce.number().min(0, "Taux négatif").max(100, "Un taux ne peut pas dépasser 100 %").nullish(),
  quantity: z.coerce.number().nullish(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date de début requise"),
  validTo: optDate,
  note: optStr,
});

export const loanSchema = z.object({
  label: z.string().trim().min(1, "Libellé requis"),
  principal: z.coerce.number().int().positive("Montant requis"),
  monthlyInstallment: z.coerce.number().int().positive("Mensualité requise"),
  startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Premier mois de retenue (AAAA-MM)"),
  grantedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'octroi requise"),
  note: optStr,
});

export const rubricSchema = z.object({
  code: z.string().trim().min(1).max(20).regex(/^[A-Z0-9_]+$/, "Code : majuscules, chiffres et _"),
  name: z.string().trim().min(1, "Nom requis").max(80),
  kind: z.enum(["GAIN", "DEDUCTION", "EMPLOYER", "INFO"]),
  frequency: z.enum(["FIXE", "VARIABLE", "PONCTUELLE"]),
  calcMode: z.enum(["AMOUNT", "RATE", "HOURS"]),
  base: z.enum(["BASE_SALARY", "BASE_SURSALAIRE", "TAXABLE_CASH", "GROSS_CASH"]).nullish(),
  defaultRate: z.coerce.number().nullish(),
  defaultAmount: z.coerce.number().int().nullish(),
  inGross: z.boolean(),
  taxable: z.boolean(),
  cnps: z.boolean(),
  cashPaid: z.boolean(),
  accountCode: z.string().trim().max(20).nullish(),
  validFrom: z.string().nullish(),
  validTo: z.string().nullish(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  active: z.boolean().optional(),
  notes: z.string().max(500).nullish(),
});

const day = (v: string | null | undefined) => (v ? new Date(`${v}T00:00:00.000Z`) : null);
export function rubricData(input: z.infer<typeof rubricSchema>) {
  return {
    ...input,
    base: input.calcMode === "RATE" ? (input.base ?? "BASE_SALARY") : null,
    accountCode: input.accountCode || null,
    notes: input.notes || null,
    validFrom: day(input.validFrom),
    validTo: day(input.validTo),
  };
}

