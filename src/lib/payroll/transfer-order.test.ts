import { describe, expect, it } from "vitest";
import { bankOf, branchOf, formatAccount, formatRib, groupLines, introText, layoutOf, letterDate, numberInWords, ofMonth, reference, suspiciousIban, type TransferLine } from "./transfer-order";

const l = (bankName: string, net = 1000): TransferLine => ({ employeeId: bankName, name: "X", bankName, account: "1", net });

describe("ordre de virement", () => {
  it("montants en toutes lettres", () => {
    const cases: [number, string][] = [
      [0, "zéro"], [21, "vingt et un"], [71, "soixante et onze"], [77, "soixante-dix-sept"], [80, "quatre-vingts"], [81, "quatre-vingt-un"], [91, "quatre-vingt-onze"], [99, "quatre-vingt-dix-neuf"],
      [100, "cent"], [200, "deux cents"], [201, "deux cent un"], [1000, "mille"], [1100, "mille cent"], [80_000, "quatre-vingt mille"], [200_000, "deux cent mille"],
      [544_490, "cinq cent quarante-quatre mille quatre cent quatre-vingt-dix"], [1_000_000, "un million"], [80_000_000, "quatre-vingts millions"],
      [2_171_380, "deux millions cent soixante et onze mille trois cent quatre-vingts"], [1_000_000_001, "un milliard un"],
    ];
    for (const [n, w] of cases) expect(numberInWords(n), String(n)).toBe(w);
    expect(() => numberInWords(-1)).toThrow();
    expect(() => numberInWords(1.5)).toThrow();
  });
  it("mois, date et référence", () => {
    expect([ofMonth("2026-08"), ofMonth("2026-10"), ofMonth("2026-12")]).toEqual(["d'Août 2026", "d'Octobre 2026", "de Décembre 2026"]);
    expect(letterDate("2026-09-01")).toEqual({ day: "01", suffix: "er", rest: "Septembre 2026" });
    expect(letterDate("2026-09-21").suffix).toBe("");
    expect([reference("DG/XX/", 1, 2026), reference("", 12, 2026)]).toEqual(["DG/XX/001/2026", "012/2026"]);
  });
  it("comptes : IBAN regroupé et contrôlé, autres numéros inchangés", () => {
    expect(formatAccount("fr7630006000011234567890189")).toBe("FR76 3000 6000 0112 3456 7890 189");
    expect(formatAccount(" 10040-01002-1 ")).toBe("10040-01002-1");
    expect(suspiciousIban("FR76 3000 6000 0112 3456 7890 189")).toBe(false);
    expect(suspiciousIban("FR76 3000 6000 0112 3456 7890 188")).toBe(true);
    expect(suspiciousIban("CM21 1000")).toBe(true);
    expect(formatRib("CM21 1111 1222 2233 3333 3333 344")).toBe("CM21 11111 22222 33333333333 44");
    expect(formatRib("FR7630006000011234567890189")).toBe("FR76 3000 6000 0112 3456 7890 189");
    expect(suspiciousIban("10040-01002-1")).toBe(false);
  });
  it("un ordre par banque, agences et accents confondus", () => {
    const lines = [l("Société Exemple-Bonanjo"), l("SOCIETE EXEMPLE - Akwa", 500), l("Autre Bank")];
    expect(groupLines(lines, true).map((g) => [g.bank, g.lines.length, g.total])).toEqual([["Société Exemple", 2, 1500], ["Autre Bank", 1, 1000]]);
    expect(groupLines(lines, false).map((g) => [g.bank, g.lines.length, g.total])).toEqual([[null, 3, 2500]]);
    expect(groupLines(lines.slice(0, 2), false)[0].bank).toBe("Société Exemple");
    expect(bankOf("CCA-Bank")).toBe("CCA-Bank");
    expect(["Banque X-Akwa", "Banque X (Bonanjo)", "Banque X, Akwa Boulevard", "CCA-Bank - Bonabéri", "Banque X"].map(branchOf)).toEqual(["Akwa", "Bonanjo", "Akwa Boulevard", "Bonabéri", ""]);
  });
  it("forme habituelle de chaque société, modifiable", () => {
    expect([layoutOf(null, "SCPB"), layoutOf({}, "AFREXIA"), layoutOf({ layout: "LETTRE" }, "SCPB")]).toEqual(["LISTE", "LETTRE", "LETTRE"]);
  });
  it("phrase d'introduction", () => {
    const [a, b] = groupLines([l("Société Exemple-Bonanjo"), l("Société Exemple-Akwa"), l("Autre Bank")], true);
    expect(introText("123", a)).toContain("les salaires suivants du personnel dont les comptes sont domiciliés à la Société Exemple :");
    expect(introText("123", b)).toContain("le salaire suivant du personnel dont le compte est domicilié à Autre Bank :");
  });
});
