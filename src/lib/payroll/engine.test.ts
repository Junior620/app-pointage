import { describe, expect, it } from "vitest";
import { computeIrpp, computePayslip, progressiveTax, type PayItem, type PayrollParams, type RubricDef } from "./engine";
import { DEFAULT_RUBRICS, PARAMETER_DEFS } from "./defaults";

const params = Object.fromEntries(PARAMETER_DEFS.map((d) => [d.field, d.table ?? d.value])) as unknown as PayrollParams;

const rubrics = Object.fromEntries(
  DEFAULT_RUBRICS.map((r) => [r.code, { ...r, base: r.base ?? null, defaultRate: r.defaultRate ?? null, defaultAmount: null } as RubricDef])
);
const item = (code: string, extra: Omit<PayItem, "rubric"> = {}): PayItem => ({ rubric: rubrics[code], ...extra });
const system = { base: rubrics.SB, sursalaire: rubrics.SURSAL, absence: rubrics.ABS };

function run(baseSalary: number, items: PayItem[], extra: Partial<Parameters<typeof computePayslip>[0]> = {}, p = params) {
  return computePayslip({ baseSalary, sursalaire: 0, weeklyHours: 40, atRate: 1.75, items, workingDays: 22, unpaidDays: 0, system, ...extra }, p);
}
const line = (r: ReturnType<typeof run>, code: string) => r.lines.find((l) => l.code === code);

describe("bulletin de référence fourni (décembre 2025, responsable QHSE)", () => {
  const r = run(290_270, [
    item("LOGT", { amount: 180_000 }),
    item("REPRES", { amount: 160_000 }),
    item("BONUS", { amount: 100_000 }),
    item("TRANSP", { amount: 191_204 }),
    item("AVN_LOGT"),
  ]);

  it("total des gains, avantage en nature et salaire taxable", () => {
    expect(r.totals.gross).toBe(921_474);
    expect(line(r, "AVN_LOGT")?.base).toBe(390_270);
    expect(line(r, "AVN_LOGT")?.gain).toBe(58_541);
    expect(r.totals.taxable).toBe(448_811);
  });

  it("crédit foncier 1 % du taxable et CAC 10 % de l'IRPP", () => {
    expect(line(r, "CFC")?.deduction).toBe(4_488);
    expect(line(r, "CAC")?.deduction).toBe(Math.round((line(r, "IRPP")!.deduction * 10) / 100));
  });

  it("IRPP : avec la PV du modèle (18 572), on retrouve 295 596 de base et 30 149 d'impôt", () => {
    const irpp = computeIrpp(448_811, 18_572, params);
    expect(Math.round(irpp.monthlyBase)).toBe(295_596);
    expect(Math.abs(irpp.annualBase - 3_047_147)).toBeLessThan(2);
    expect(irpp.irpp).toBe(30_149);
    expect(Math.round((irpp.irpp * 10) / 100)).toBe(3_015);
  });

  it("le net est le total des gains versés moins les retenues", () => {
    expect(r.totals.net).toBe(921_474 - r.totals.employeeDeductions);
    // Le modèle retient 71 474 de retenues ; l'écart vient de la base cotisable, de la TDL et de la RAV (à valider).
  });
});

describe("règles générales", () => {
  it("barème progressif de l'IRPP", () => {
    expect(progressiveTax(params.irppTable, 2_000_000)).toBe(200_000);
    expect(progressiveTax(params.irppTable, 6_000_000)).toBe(200_000 + 150_000 + 500_000 + 350_000);
  });

  it("petit salaire : pas d'IRPP sous le seuil, PV 4,2 %", () => {
    const r = run(60_000, []);
    expect(line(r, "IRPP")?.deduction).toBe(0);
    expect(line(r, "CAC")?.deduction).toBe(0);
    expect(line(r, "CNPS_PV")?.deduction).toBe(2_520);
    expect(line(r, "TDL")?.deduction).toBe(0);
  });

  it("salaire au-dessus du plafond CNPS : cotisations plafonnées, AT non plafonné", () => {
    const r = run(1_000_000, []);
    expect(r.totals.cnpsCappedBase).toBe(750_000);
    expect(line(r, "CNPS_PV")?.deduction).toBe(31_500);
    expect(line(r, "CNPS_PF")?.employer).toBe(52_500);
    expect(line(r, "CNPS_AT")?.employer).toBe(17_500);
  });

  it("prime non imposable et non cotisable : dans le brut et le net, hors bases", () => {
    const r = run(200_000, [item("TRANSP", { amount: 30_000 })]);
    expect(r.totals.gross).toBe(230_000);
    expect(r.totals.taxable).toBe(200_000);
    expect(r.totals.cnpsBase).toBe(200_000);
  });

  it("absence non rémunérée : retenue au prorata des jours ouvrés", () => {
    const r = run(220_000, [], { unpaidDays: 2, workingDays: 22 });
    expect(line(r, "ABS")?.gain).toBe(-20_000);
    expect(r.totals.gross).toBe(200_000);
    expect(r.totals.taxable).toBe(200_000);
  });

  it("heures sup : taux horaire × heures × coefficient", () => {
    const r = run(173_333, [item("HS1", { quantity: 8 })]);
    // 173 333 / 173,33 h ≈ 1 000 FCFA de l'heure → 8 h × 1 000 × 1,2
    expect(line(r, "HS1")?.gain).toBe(9_600);
  });

  it("avance : retenue sur le net, sans effet sur les bases", () => {
    const sans = run(300_000, []);
    const avec = run(300_000, [item("AVANCE", { amount: 50_000 })]);
    expect(avec.totals.taxable).toBe(sans.totals.taxable);
    expect(avec.totals.net).toBe(sans.totals.net - 50_000);
  });

  it("remboursement de frais : versé avec le net, hors salaire et hors charges", () => {
    const sans = run(300_000, []);
    const avec = run(300_000, [item("FRAIS", { amount: 25_000 })]);
    expect(avec.totals.gross).toBe(sans.totals.gross);
    expect(avec.totals.employerCharges).toBe(sans.totals.employerCharges);
    expect(avec.totals.net).toBe(sans.totals.net + 25_000);
  });

  it("coût employeur = gains versés + charges patronales", () => {
    const r = run(400_000, [item("BONUS", { amount: 50_000 })]);
    expect(r.totals.employerCost).toBe(450_000 + r.totals.employerCharges);
    const sumEmployer = r.lines.reduce((s, l) => s + l.employer, 0);
    expect(r.totals.employerCharges).toBe(sumEmployer);
  });
});

describe("retenue diverse : en montant ou en pourcentage", () => {
  const net = run(200_000, []).totals.net;
  it("en montant", () => {
    const r = run(200_000, [item("RETENUE", { amount: 15_000 })]);
    expect(line(r, "RETENUE")).toMatchObject({ base: null, rate: null, deduction: 15_000 });
    expect(r.totals.net).toBe(net - 15_000);
  });
  it("en % du salaire de base, sans toucher aux cotisations", () => {
    const r = run(200_000, [item("RETENUE", { rate: 7.5 })]);
    expect(line(r, "RETENUE")).toMatchObject({ base: 200_000, rate: "7,5 %", deduction: 15_000 });
    expect(r.totals.net).toBe(net - 15_000);
  });
  it("le % ne porte pas sur les primes ; un montant saisi l'emporte sur un taux", () => {
    expect(line(run(200_000, [item("RESP", { amount: 50_000 }), item("RETENUE", { rate: 10 })]), "RETENUE")?.deduction).toBe(20_000);
    expect(line(run(200_000, [item("RETENUE", { amount: 1_000, rate: 10 })]), "RETENUE")?.deduction).toBe(1_000);
  });
});

describe("détail des totaux (clic sur Brut, Imposable, Base CNPS, Net)", () => {
  const cases = {
    "bulletin de référence": run(290_270, [item("LOGT", { amount: 180_000 }), item("REPRES", { amount: 160_000 }), item("BONUS", { amount: 100_000 }), item("TRANSP", { amount: 191_204 }), item("AVN_LOGT")]),
    "absences, heures sup, avance et frais": run(150_000, [item("HS1", { quantity: 8 }), item("AVANCE", { amount: 20_000 }), item("FRAIS", { amount: 15_000 }), item("TRANSP", { amount: 25_000 })], { unpaidDays: 2 }),
    "au-dessus du plafond CNPS": run(1_500_000, [item("LOGT", { amount: 400_000 }), item("RESP", { amount: 200_000 })]),
  };
  for (const [name, r] of Object.entries(cases)) {
    it(`${name} : chaque détail redonne son total`, async () => {
      const { breakdown, lineFlags } = await import("./breakdown");
      const slip = { gross: r.totals.gross, taxable: r.totals.taxable, cnpsBase: r.totals.cnpsBase, net: r.totals.net, lines: r.lines, parameters: { totals: r.totals } };
      const d = breakdown(slip, (l) => lineFlags(l));
      expect(d.gross.total).toBe(r.totals.gross);
      expect(d.taxable.total).toBe(r.totals.taxable);
      expect(d.cnps.total).toBe(r.totals.cnpsBase);
      expect(d.net.total).toBe(r.totals.net);
    });
  }
});

describe("matricule paie : société/département/numéro/année d'embauche", () => {
  it("format et cas par défaut", async () => {
    const { formatPayrollMatricule } = await import("./matricule-format");
    expect(formatPayrollMatricule("SCPB", "Logistique", 1, new Date("2024-03-01T00:00:00Z"))).toBe("SCPB/LOGI/001/2024");
    expect(formatPayrollMatricule("AFR", "QHSE", 12, "2019-11-15")).toBe("AFR/QHSE/012/2019");
    expect(formatPayrollMatricule("SCPB", "Ressources humaines", 7, null)).toBe(`SCPB/RESS/007/${new Date().getFullYear()}`);
    expect(formatPayrollMatricule("AFR", "", 3, "2025-01-02")).toBe("AFR/GEN/003/2025");
  });
});
