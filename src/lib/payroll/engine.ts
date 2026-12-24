/**
 * Moteur de paie : fonction pure, sans accès à la base.
 * Tous les taux, plafonds et barèmes viennent de `PayrollParams` (table payroll_parameters, datée) ;
 * le traitement fiscal et social de chaque prime vient de sa rubrique (imposable, cotisable…).
 * Chaque ligne garde sa base et son taux pour afficher le détail du calcul (cahier des charges §3.4).
 */

export type RubricKind = "GAIN" | "DEDUCTION" | "EMPLOYER" | "INFO";
export type CalcMode = "AMOUNT" | "RATE" | "HOURS";
export type RubricBase = "BASE_SALARY" | "BASE_SURSALAIRE" | "TAXABLE_CASH" | "GROSS_CASH";

export type RubricDef = {
  code: string;
  name: string;
  kind: RubricKind;
  calcMode: CalcMode;
  base: RubricBase | null;
  defaultRate: number | null;
  defaultAmount: number | null;
  inGross: boolean;
  taxable: boolean;
  cnps: boolean;
  cashPaid: boolean;
  sortOrder: number;
  accountCode?: string | null;
};

/** Élément fixe ou variable appliqué au salarié pour le mois. */
export type PayItem = {
  rubric: RubricDef;
  amount?: number | null;
  /** Taux en % (mode RATE) ou coefficient (mode HOURS, 1,2 = +20 %). */
  rate?: number | null;
  /** Nombre d'heures (mode HOURS) ou multiplicateur d'un montant. */
  quantity?: number | null;
  label?: string | null;
};

/** Barème : tranches croissantes ; `upTo: null` = au-delà. */
export type Bracket = { upTo: number | null; rate?: number; amount?: number };

export type PayrollParams = {
  /** Plafond mensuel des cotisations CNPS (FCFA). */
  cnpsCeiling: number;
  /** Pension vieillesse, invalidité, décès : part salariale et patronale (%). */
  pvidEmployee: number;
  pvidEmployer: number;
  /** Prestations familiales, patronal (%). */
  familyAllowance: number;
  /** 1 : accidents du travail calculés sur la base plafonnée ; 0 : sur la base totale. */
  atCapped: number;
  /** IRPP : abattement pour frais professionnels (%), abattement annuel (FCFA), seuil d'exonération mensuel. */
  irppProfessionalAllowance: number;
  irppAnnualAllowance: number;
  irppThreshold: number;
  /** Barème annuel progressif de l'IRPP (taux en %). */
  irppTable: Bracket[];
  /** Centimes additionnels communaux (% de l'IRPP). */
  cacRate: number;
  /** Crédit foncier : salarié et patronal (% du salaire taxable). */
  cfcEmployee: number;
  cfcEmployer: number;
  /** Fonds national de l'emploi, patronal (% du salaire taxable). */
  fneEmployer: number;
  /** Redevance audiovisuelle : montant mensuel selon le salaire brut. */
  ravTable: Bracket[];
  /** Taxe de développement local : montant mensuel selon le salaire de base. */
  tdlTable: Bracket[];
  /** Jours ouvrés retenus pour une journée d'absence (0 = jours ouvrés du mois). */
  absenceDivisor: number;
};

export type PayInput = {
  baseSalary: number;
  sursalaire: number;
  weeklyHours: number;
  /** Taux accidents du travail de l'employeur (%). */
  atRate: number;
  items: PayItem[];
  /** Jours ouvrés du mois et jours non rémunérés (absences injustifiées, hors contrat…). */
  workingDays: number;
  unpaidDays: number;
  /** Rubriques du moteur (salaire de base, sursalaire, retenue d'absence). */
  system: { base: RubricDef; sursalaire: RubricDef; absence: RubricDef };
};

export type LineSection = "GAIN" | "BENEFIT" | "DEDUCTION" | "OTHER_DEDUCTION" | "EMPLOYER" | "INFO";

export type PayLine = {
  code: string;
  label: string;
  section: LineSection;
  base: number | null;
  /** Taux affiché : « 4,20 % », « 120 % », « barème »… */
  rate: string | null;
  gain: number;
  deduction: number;
  employer: number;
  /** Information complémentaire (ex. base annuelle de l'IRPP). */
  note?: string | null;
  /** Gain versé hors du salaire brut (remboursement de frais…). */
  outOfGross?: boolean;
  /** Gains et avantages : bases auxquelles la ligne est ajoutée (détail des totaux). */
  counts?: { gross: boolean; taxable: boolean; cnps: boolean };
  accountCode?: string | null;
};

export type PayResult = {
  lines: PayLine[];
  totals: {
    /** Total des gains (rubriques comptées dans le brut). */
    gross: number;
    /** Avantages calculés ou en nature (imposables, non versés). */
    benefits: number;
    taxable: number;
    cnpsBase: number;
    cnpsCappedBase: number;
    /** Retenues légales et autres retenues sur le salarié. */
    employeeDeductions: number;
    employerCharges: number;
    /** Gains versés hors brut (remboursements de frais…). */
    nonGrossCash: number;
    net: number;
    employerCost: number;
    irppAnnualBase: number;
  };
};

const round = (n: number) => Math.round(n + Number.EPSILON * Math.sign(n));

export function fmtRate(pct: number): string {
  return `${pct.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
}

/** Montant fixe de la tranche où se situe `value` (RAV, TDL). */
export function bracketAmount(table: Bracket[], value: number): number {
  for (const b of table) {
    if (b.upTo === null || value <= b.upTo) return b.amount ?? 0;
  }
  return 0;
}

/** Impôt progressif : chaque tranche est taxée à son taux (IRPP). */
export function progressiveTax(table: Bracket[], value: number): number {
  let tax = 0;
  let lower = 0;
  for (const b of table) {
    if (value <= lower) break;
    const upper = b.upTo === null ? value : Math.min(value, b.upTo);
    tax += ((upper - lower) * (b.rate ?? 0)) / 100;
    if (b.upTo === null) break;
    lower = b.upTo;
  }
  return tax;
}

/**
 * IRPP mensuel : (taxable − abattement frais pro − PV salariale) × 12 − abattement annuel,
 * barème annuel progressif, divisé par 12. Exonéré sous le seuil mensuel.
 */
export function computeIrpp(
  taxable: number,
  pvidEmployee: number,
  p: Pick<PayrollParams, "irppProfessionalAllowance" | "irppAnnualAllowance" | "irppThreshold" | "irppTable">
): { irpp: number; monthlyBase: number; annualBase: number } {
  if (taxable < p.irppThreshold) return { irpp: 0, monthlyBase: 0, annualBase: 0 };
  const monthlyBase = Math.max(0, (taxable * (100 - p.irppProfessionalAllowance)) / 100 - pvidEmployee);
  const annualBase = Math.max(0, monthlyBase * 12 - p.irppAnnualAllowance);
  return { irpp: round(progressiveTax(p.irppTable, annualBase) / 12), monthlyBase, annualBase };
}

export function hourlyRate(input: Pick<PayInput, "baseSalary" | "sursalaire" | "weeklyHours">): number {
  const monthlyHours = (input.weeklyHours * 52) / 12;
  return monthlyHours > 0 ? (input.baseSalary + input.sursalaire) / monthlyHours : 0;
}

export function computePayslip(input: PayInput, p: PayrollParams): PayResult {
  const lines: PayLine[] = [];
  let gross = 0;
  let benefits = 0;
  let taxable = 0;
  let cnpsBase = 0;
  let nonGrossCash = 0;
  let taxableCash = 0;
  let grossCash = 0;
  /** Avantages en nature comptés dans le brut : imposés mais pas versés avec le net. */
  let benefitsInGross = 0;

  const addGain = (r: RubricDef, label: string, amount: number, base: number | null, rate: string | null) => {
    if (amount === 0 && r.code !== input.system.base.code) return;
    const benefit = !r.cashPaid;
    lines.push({
      code: r.code,
      label,
      section: benefit ? "BENEFIT" : "GAIN",
      base,
      rate,
      gain: amount,
      deduction: 0,
      employer: 0,
      accountCode: r.accountCode ?? null,
      ...(!r.inGross && r.cashPaid && { outOfGross: true }),
      counts: { gross: r.inGross, taxable: r.taxable, cnps: r.cnps },
    });
    if (r.inGross) gross += amount;
    if (benefit) {
      benefits += amount;
      if (r.inGross) benefitsInGross += amount;
    }
    else if (!r.inGross) nonGrossCash += amount;
    if (r.taxable) taxable += amount;
    if (r.cnps) cnpsBase += amount;
    if (r.cashPaid && r.inGross) {
      grossCash += amount;
      if (r.taxable) taxableCash += amount;
    }
  };

  // 1. Salaire de base, sursalaire, absences non rémunérées.
  addGain(input.system.base, input.system.base.name, input.baseSalary, input.baseSalary, "100 %");
  if (input.sursalaire) addGain(input.system.sursalaire, input.system.sursalaire.name, input.sursalaire, input.sursalaire, "100 %");
  if (input.unpaidDays > 0) {
    const divisor = p.absenceDivisor > 0 ? p.absenceDivisor : input.workingDays;
    const monthly = input.baseSalary + input.sursalaire;
    const days = Math.min(input.unpaidDays, divisor);
    const amount = divisor > 0 ? -round((monthly * days) / divisor) : 0;
    addGain(input.system.absence, `${input.system.absence.name} (${days} j)`, amount, monthly, `${days}/${divisor} j`);
  }

  const amountOf = (it: PayItem): number => (it.amount ?? it.rubric.defaultAmount ?? 0) * (it.quantity && it.rubric.calcMode === "AMOUNT" ? it.quantity : 1);
  const rateOf = (it: PayItem): number => it.rate ?? it.rubric.defaultRate ?? 0;
  const baseValue = (b: RubricBase | null): number => {
    switch (b) {
      case "BASE_SURSALAIRE":
        return input.baseSalary + input.sursalaire;
      case "TAXABLE_CASH":
        return taxableCash;
      case "GROSS_CASH":
        return grossCash;
      default:
        return input.baseSalary;
    }
  };
  const byOrder = (a: PayItem, b: PayItem) => a.rubric.sortOrder - b.rubric.sortOrder || a.rubric.code.localeCompare(b.rubric.code);
  const label = (it: PayItem) => it.label?.trim() || it.rubric.name;

  // 2. Gains au montant et heures sup, puis gains au taux (calculés sur les gains précédents).
  const gainItems = input.items.filter((i) => i.rubric.kind === "GAIN").sort(byOrder);
  const hourly = hourlyRate(input);
  for (const it of gainItems.filter((i) => i.rubric.calcMode !== "RATE")) {
    if (it.rubric.calcMode === "HOURS") {
      const hours = it.quantity ?? 0;
      const coef = rateOf(it) || 1;
      const amount = round(hours * hourly * coef);
      addGain(it.rubric, `${label(it)} (${hours.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} h)`, amount, round(hourly), fmtRate(coef * 100));
    } else {
      const amount = round(amountOf(it));
      addGain(it.rubric, label(it), amount, amount, "100 %");
    }
  }
  for (const it of gainItems.filter((i) => i.rubric.calcMode === "RATE")) {
    const base = baseValue(it.rubric.base);
    const rate = rateOf(it);
    addGain(it.rubric, label(it), round((base * rate) / 100), base, fmtRate(rate));
  }

  // 3. Retenues légales du salarié.
  const capped = Math.min(cnpsBase, p.cnpsCeiling);
  const deduction = (code: string, lbl: string, base: number | null, rate: string | null, amount: number, note?: string) => {
    lines.push({ code, label: lbl, section: "DEDUCTION", base, rate, gain: 0, deduction: amount, employer: 0, note: note ?? null });
    return amount;
  };
  let employeeDeductions = 0;
  const pvid = round((capped * p.pvidEmployee) / 100);
  employeeDeductions += deduction("CNPS_PV", "Pension vieillesse (PV)", capped, fmtRate(p.pvidEmployee), pvid);
  employeeDeductions += deduction("TDL", "Taxe de développement local (TDL)", input.baseSalary, "barème", round(bracketAmount(p.tdlTable, input.baseSalary)));
  employeeDeductions += deduction("CFC", "Crédit foncier (CF)", taxable, fmtRate(p.cfcEmployee), round((taxable * p.cfcEmployee) / 100));
  employeeDeductions += deduction("RAV", "Redevance audiovisuelle (RAV)", gross, "barème", round(bracketAmount(p.ravTable, gross)));

  const { irpp, monthlyBase: irppMonthlyBase, annualBase: irppAnnualBase } = computeIrpp(taxable, pvid, p);
  employeeDeductions += deduction(
    "IRPP",
    "Impôt sur le revenu (IRPP)",
    round(irppMonthlyBase),
    "barème",
    irpp,
    irpp > 0 ? `Base annuelle ${round(irppAnnualBase).toLocaleString("fr-FR")}` : `Exonéré (salaire taxable < ${p.irppThreshold.toLocaleString("fr-FR")})`
  );
  employeeDeductions += deduction("CAC", "Centimes additionnels communaux (CAC)", irpp, fmtRate(p.cacRate), round((irpp * p.cacRate) / 100));

  // 4. Autres retenues (avances, prêts, retenues diverses).
  for (const it of input.items.filter((i) => i.rubric.kind === "DEDUCTION").sort(byOrder)) {
    // Une retenue au montant peut aussi être saisie en % (du salaire de base, sauf base propre à la rubrique).
    const isRate = it.rubric.calcMode === "RATE" || (it.rubric.calcMode === "AMOUNT" && it.amount == null && it.rate != null);
    const base = isRate ? baseValue(it.rubric.base) : null;
    const amount = isRate ? round(((base ?? 0) * rateOf(it)) / 100) : round(amountOf(it));
    if (amount === 0) continue;
    lines.push({
      code: it.rubric.code,
      label: label(it),
      section: "OTHER_DEDUCTION",
      base,
      rate: isRate ? fmtRate(rateOf(it)) : null,
      gain: 0,
      deduction: amount,
      employer: 0,
      accountCode: it.rubric.accountCode ?? null,
    });
    employeeDeductions += amount;
  }

  // 5. Charges patronales.
  let employerCharges = 0;
  const employer = (code: string, lbl: string, base: number, rate: number) => {
    const amount = round((base * rate) / 100);
    lines.push({ code, label: lbl, section: "EMPLOYER", base, rate: fmtRate(rate), gain: 0, deduction: 0, employer: amount });
    employerCharges += amount;
  };
  employer("CNPS_PF", "Prestations familiales", capped, p.familyAllowance);
  employer("CNPS_PV_EMP", "Pension vieillesse, invalidité, décès", capped, p.pvidEmployer);
  employer("CNPS_AT", "Accidents du travail", p.atCapped ? capped : cnpsBase, input.atRate);
  employer("CFC_EMP", "Crédit foncier (patronal)", taxable, p.cfcEmployer);
  employer("FNE", "Fonds national de l'emploi", taxable, p.fneEmployer);
  for (const it of input.items.filter((i) => i.rubric.kind === "EMPLOYER").sort(byOrder)) {
    if (it.rubric.calcMode === "RATE") employer(it.rubric.code, label(it), baseValue(it.rubric.base), rateOf(it));
    else {
      const amount = round(amountOf(it));
      if (amount === 0) continue;
      lines.push({ code: it.rubric.code, label: label(it), section: "EMPLOYER", base: null, rate: null, gain: 0, deduction: 0, employer: amount });
      employerCharges += amount;
    }
  }

  // 6. Lignes d'information.
  for (const it of input.items.filter((i) => i.rubric.kind === "INFO").sort(byOrder)) {
    lines.push({ code: it.rubric.code, label: label(it), section: "INFO", base: null, rate: null, gain: 0, deduction: 0, employer: 0, note: String(round(amountOf(it))) });
  }

  const cash = gross - benefitsInGross + nonGrossCash;
  return {
    lines,
    totals: {
      gross,
      benefits,
      taxable,
      cnpsBase,
      cnpsCappedBase: capped,
      employeeDeductions,
      employerCharges,
      nonGrossCash,
      net: cash - employeeDeductions,
      employerCost: cash + employerCharges,
      irppAnnualBase: round(irppAnnualBase),
    },
  };
}
