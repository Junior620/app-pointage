"use client";

import { downloadBlob } from "@/lib/documents/download";
import { finishSheet, setColumnFormats } from "@/lib/excel-format";
import { generatedAtLabel } from "@/lib/export-format";
import { PDF_TABLE, addPdfHeader, addPdfNotice, createPdf, lastTableY, savePdf } from "@/lib/pdf-kit";
import { DEDUCTION_CODES, EMPLOYER_CODES, LEGAL_LINE_LABELS, fmtMoney, monthLabel } from "./labels";

export type ReportRow = {
  structure: string;
  legalName: string;
  month: string;
  status: "DRAFT" | "FINAL" | "SUPERSEDED";
  employeeId: string;
  name: string;
  payrollMatricule: string;
  department: string | null;
  establishment: string | null;
  gross: number;
  taxable: number;
  cnpsBase: number;
  deductions: Record<string, number>;
  otherDeductions: number;
  employeeDeductions: number;
  employer: Record<string, number>;
  otherEmployer: number;
  employerCharges: number;
  net: number;
  employerCost: number;
};
export type Report = { from: string; to: string; structures: string[]; rows: ReportRow[] };
export type GroupBy = "employee" | "department" | "establishment" | "month" | "structure";

export const GROUP_LABELS: Record<GroupBy, string> = {
  employee: "Salarié",
  department: "Département",
  establishment: "Établissement",
  month: "Mois",
  structure: "Société",
};

export type Agg = Omit<ReportRow, "structure" | "legalName" | "month" | "status" | "employeeId" | "name" | "payrollMatricule" | "department" | "establishment"> & { key: string; label: string; count: number; structures: string[] };

const NUM_KEYS = ["gross", "taxable", "cnpsBase", "otherDeductions", "employeeDeductions", "otherEmployer", "employerCharges", "net", "employerCost"] as const;

export function aggregate(rows: ReportRow[], by: GroupBy): Agg[] {
  const map = new Map<string, Agg>();
  for (const r of rows) {
    const key =
      by === "employee" ? `${r.structure}:${r.employeeId}` : by === "department" ? (r.department ?? "—") : by === "establishment" ? (r.establishment ?? "—") : by === "month" ? r.month : r.structure;
    const label = by === "employee" ? `${r.name} (${r.payrollMatricule})` : by === "month" ? monthLabel(r.month) : by === "structure" ? r.legalName : key;
    let a = map.get(key);
    if (!a) {
      a = { key, label, count: 0, structures: [], deductions: {}, employer: {}, ...Object.fromEntries(NUM_KEYS.map((k) => [k, 0])) } as unknown as Agg;
      map.set(key, a);
    }
    a.count++;
    if (!a.structures.includes(r.structure)) a.structures.push(r.structure);
    for (const k of NUM_KEYS) a[k] += r[k];
    for (const c of DEDUCTION_CODES) a.deductions[c] = (a.deductions[c] ?? 0) + (r.deductions[c] ?? 0);
    for (const c of EMPLOYER_CODES) a.employer[c] = (a.employer[c] ?? 0) + (r.employer[c] ?? 0);
  }
  return [...map.values()].sort((x, y) => (by === "month" ? x.key.localeCompare(y.key) : x.label.localeCompare(y.label, "fr")));
}

export function totalOf(aggs: Agg[]): Agg {
  return aggregate(
    aggs.map((a) => ({ ...a, structure: "", legalName: "", month: "", status: "FINAL", employeeId: "", name: "", payrollMatricule: "", department: null, establishment: null })) as ReportRow[],
    "structure"
  )[0];
}

const periodLabel = (r: Report) => (r.from === r.to ? monthLabel(r.from) : `${monthLabel(r.from)} à ${monthLabel(r.to)}`);

/** Classeur : une feuille par vue (retenues salariales, charges patronales, coût global) + le détail par salarié. */
export async function exportReportExcel(report: Report, by: GroupBy, title: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pointage RH";
  const aggs = aggregate(report.rows, by);
  const sheets: { name: string; cols: { header: string; key: string; width?: number }[]; value: (a: Agg) => Record<string, unknown> }[] = [
    {
      name: "Retenues salariales",
      cols: [
        { header: GROUP_LABELS[by], key: "label", width: 34 },
        { header: "Bulletins", key: "count", width: 10 },
        { header: "Brut", key: "gross", width: 14 },
        { header: "Imposable", key: "taxable", width: 14 },
        { header: "Base CNPS", key: "cnpsBase", width: 14 },
        ...DEDUCTION_CODES.map((c) => ({ header: LEGAL_LINE_LABELS[c], key: c, width: 14 })),
        { header: "Autres retenues", key: "otherDeductions", width: 14 },
        { header: "Total retenues", key: "employeeDeductions", width: 14 },
        { header: "Net à payer", key: "net", width: 14 },
      ],
      value: (a) => ({ ...a, ...a.deductions }),
    },
    {
      name: "Charges patronales",
      cols: [
        { header: GROUP_LABELS[by], key: "label", width: 34 },
        { header: "Brut", key: "gross", width: 14 },
        ...EMPLOYER_CODES.map((c) => ({ header: LEGAL_LINE_LABELS[c], key: c, width: 14 })),
        { header: "Autres charges", key: "otherEmployer", width: 14 },
        { header: "Total charges", key: "employerCharges", width: 14 },
      ],
      value: (a) => ({ ...a, ...a.employer }),
    },
    {
      name: "Coût global",
      cols: [
        { header: GROUP_LABELS[by], key: "label", width: 34 },
        { header: "Bulletins", key: "count", width: 10 },
        { header: "Brut", key: "gross", width: 14 },
        { header: "Charges patronales", key: "employerCharges", width: 16 },
        { header: "Net à payer", key: "net", width: 14 },
        { header: "Coût employeur", key: "employerCost", width: 16 },
      ],
      value: (a) => a,
    },
  ];
  const total = aggs.length ? totalOf(aggs) : null;
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.columns = s.cols;
    aggs.forEach((a) => ws.addRow(s.value(a)));
    setColumnFormats(ws, Object.fromEntries(s.cols.filter((c) => c.key !== "label" && c.key !== "count").map((c) => [c.key, "#,##0"])));
    finishSheet(ws);
    if (total) {
      const row = ws.addRow({ ...s.value(total), label: "TOTAL" });
      row.font = { bold: true };
    }
    ws.addRow([]);
    ws.addRow([`${title} · ${periodLabel(report)} · généré le ${generatedAtLabel()}`]);
  }
  const detail = wb.addWorksheet("Détail par salarié");
  detail.columns = [
    { header: "Société", key: "legalName", width: 22 },
    { header: "Mois", key: "month", width: 10 },
    { header: "Matricule", key: "payrollMatricule", width: 12 },
    { header: "Salarié", key: "name", width: 28 },
    { header: "Département", key: "department", width: 18 },
    { header: "Brut", key: "gross", width: 13 },
    { header: "Imposable", key: "taxable", width: 13 },
    ...DEDUCTION_CODES.map((c) => ({ header: LEGAL_LINE_LABELS[c], key: c, width: 12 })),
    { header: "Total retenues", key: "employeeDeductions", width: 13 },
    { header: "Net à payer", key: "net", width: 13 },
    { header: "Charges patronales", key: "employerCharges", width: 14 },
    { header: "Coût employeur", key: "employerCost", width: 14 },
    { header: "Statut", key: "status", width: 11 },
  ];
  report.rows.forEach((r) => detail.addRow({ ...r, ...r.deductions, status: r.status === "FINAL" ? "Définitif" : "Provisoire" }));
  setColumnFormats(detail, Object.fromEntries(["gross", "taxable", ...DEDUCTION_CODES, "employeeDeductions", "net", "employerCharges", "employerCost"].map((k) => [k, "#,##0"])));
  finishSheet(detail);

  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `etats-paie_${report.from}_${report.to}.xlsx`);
}

export async function exportReportPdf(report: Report, by: GroupBy, title: string, provisional: boolean) {
  const { autoTable } = await import("jspdf-autotable");
  const doc = await createPdf({ orientation: "landscape", unit: "mm", format: "a4" });
  const aggs = aggregate(report.rows, by);
  const total = aggs.length ? totalOf(aggs) : null;
  let y = await addPdfHeader(doc, {
    title,
    structures: report.structures,
    subtitle: [`${periodLabel(report)} · ${report.rows.length} bulletin(s) · par ${GROUP_LABELS[by].toLowerCase()} · généré le ${generatedAtLabel()}`],
  });
  if (provisional) y = addPdfNotice(doc, "Contient des bulletins provisoires (paies non encore validées par la DG).", y);
  const m = (n: number) => fmtMoney(n);
  const tables: { title: string; head: string[]; row: (a: Agg) => string[] }[] = [
    {
      title: "Retenues salariales",
      head: [GROUP_LABELS[by], "Brut", "Imposable", ...DEDUCTION_CODES.map((c) => LEGAL_LINE_LABELS[c]), "Autres", "Total", "Net à payer"],
      row: (a) => [a.label, m(a.gross), m(a.taxable), ...DEDUCTION_CODES.map((c) => m(a.deductions[c] ?? 0)), m(a.otherDeductions), m(a.employeeDeductions), m(a.net)],
    },
    {
      title: "Charges patronales et coût global",
      head: [GROUP_LABELS[by], "Brut", ...EMPLOYER_CODES.map((c) => LEGAL_LINE_LABELS[c]), "Autres", "Total charges", "Coût employeur"],
      row: (a) => [a.label, m(a.gross), ...EMPLOYER_CODES.map((c) => m(a.employer[c] ?? 0)), m(a.otherEmployer), m(a.employerCharges), m(a.employerCost)],
    },
  ];
  for (const [i, t] of tables.entries()) {
    if (i > 0) y = lastTableY(doc, y) + 10;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(t.title, 14, y);
    const body = aggs.map(t.row);
    autoTable(doc, {
      ...PDF_TABLE,
      startY: y + 2,
      head: [t.head],
      body,
      foot: total ? [t.row({ ...total, label: "TOTAL" })] : undefined,
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
      styles: { ...PDF_TABLE.styles, fontSize: 7 },
      columnStyles: Object.fromEntries(t.head.map((_, k) => [k, k === 0 ? { cellWidth: 48 } : { halign: "right" as const }])),
    });
  }
  savePdf(doc, `etats-paie_${report.from}_${report.to}.pdf`);
}
