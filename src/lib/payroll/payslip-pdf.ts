"use client";

import type { jsPDF } from "jspdf";
import { createPdf, lastTableY, PDF_COLORS } from "@/lib/pdf-kit";
import { structureLogoDataUrl } from "@/lib/pdf-branding";
import { STRUCTURE_BRANDS, isStructureCode } from "@/lib/brand";
import type { PayLine } from "./engine";
import { CONTRACT_TYPE_LABELS, PAYMENT_METHOD_LABELS, fmtMoney, monthLabel } from "./labels";

/** Bulletin tel que renvoyé par /api/payroll/payslips (calcul figé). */
export type PayslipDoc = {
  id: string;
  version: number;
  status: "DRAFT" | "FINAL" | "SUPERSEDED";
  correctsId: string | null;
  gross: number;
  taxable: number;
  cnpsBase: number;
  employeeDeductions: number;
  employerCharges: number;
  net: number;
  employerCost: number;
  lines: PayLine[];
  /** Copie des paramètres et totaux du calcul (dont la base CNPS plafonnée). */
  parameters?: { totals?: { cnpsCappedBase?: number } };
  snapshot: {
    employee: {
      firstName: string;
      lastName: string;
      matricule: string;
      payrollMatricule: string;
      jobTitle: string | null;
      department: string | null;
      category: string | null;
      grade: string | null;
      hireDate: string | null;
      cnpsNumber: string | null;
      bankName: string | null;
      bankAccount: string | null;
      paymentMethod: keyof typeof PAYMENT_METHOD_LABELS;
    };
    contract: { type: keyof typeof CONTRACT_TYPE_LABELS };
    employer: {
      structure: string;
      legalName: string;
      address: string | null;
      city: string | null;
      phone: string | null;
      taxNumber: string | null;
      cnpsNumber: string | null;
      signatoryName: string | null;
      signatoryTitle: string | null;
    };
    attendance: { effectiveDays: number; calendarDays: number };
    unvalidatedParameters?: string[];
  };
};

export type PayslipBatch = { period: { month: string; paymentDate: string | null }; data: PayslipDoc[] };

/** Couleur de la société (bulletin, sinon brand.ts) et sa teinte claire pour le fond du bloc INFORMATIONS. */
/** Couleur du bulletin propre à une société, si elle diffère de sa couleur dans l'application. */
const PAYSLIP_HEX: Record<string, string> = { SCPB: "#c9a227" };

function structureColors(structure: string): { solid: RGB; tint: RGB } {
  const hex = PAYSLIP_HEX[structure] ?? (isStructureCode(structure) ? STRUCTURE_BRANDS[structure].hex : "#d6a64a");
  const solid = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
  const tint = solid.map((c) => Math.round(255 - (255 - c) * 0.16)) as RGB;
  return { solid, tint };
}
type RGB = [number, number, number];
const fr = (key: string | null | undefined) => (key ? key.split("-").reverse().join("/") : "");

function periodRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`01/${String(m).padStart(2, "0")}/${y}`, `${last}/${String(m).padStart(2, "0")}/${y}`];
}

async function drawPayslip(doc: jsPDF, p: PayslipDoc, month: string, paymentDate: string | null, order: number) {
  const { default: autoTable } = await import("jspdf-autotable");
  const e = p.snapshot.employee;
  const emp = p.snapshot.employer;
  const L = 12;
  const W = 186;
  doc.setDrawColor(40);
  doc.setLineWidth(0.3);

  // En-tête : employeur à gauche, période à droite (même découpage que le modèle fourni).
  const top = 12;
  const headH = 32;
  doc.rect(L, top, 80, headH);
  doc.rect(L + 80, top, W - 80, headH);
  const logo = await structureLogoDataUrl(emp.structure);
  let tx = L + 3;
  if (logo) {
    const h = 12;
    try {
      doc.addImage(logo.data, "PNG", L + 3, top + 3, h * logo.aspect, h, `logo-${emp.structure}`, "FAST");
      tx = L + 3;
    } catch {
      /* logo illisible : on continue sans */
    }
  }
  doc.setTextColor(...PDF_COLORS.ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const textTop = logo ? top + 19 : top + 6;
  doc.text(emp.legalName, tx, textTop);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  const info = [
    [emp.address, emp.city].filter(Boolean).join(", "),
    [emp.taxNumber && `NIU : ${emp.taxNumber}`, emp.cnpsNumber && `CNPS : ${emp.cnpsNumber}`].filter(Boolean).join("   "),
    emp.phone ? `Tél. : ${emp.phone}` : "",
  ].filter(Boolean);
  info.forEach((t, i) => doc.text(t, tx, textTop + 3.5 + i * 3.2, { maxWidth: 74 }));

  const rx = L + 80;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("BULLETIN DE PAIE", rx + (W - 80) / 2, top + 7, { align: "center" });
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  doc.text("PAY SLIP", rx + (W - 80) / 2, top + 11, { align: "center" });
  doc.setFontSize(8.5);
  doc.text("Jours effectifs / Effective days", rx + 12, top + 20);
  doc.setFont("helvetica", "bold");
  doc.text(String(p.snapshot.attendance?.effectiveDays ?? ""), L + W - 4, top + 20, { align: "right" });
  doc.setFont("helvetica", "normal");
  const [d1, d2] = periodRange(month);
  doc.text("PÉRIODE / PERIOD :", rx + 12, top + 27);
  doc.setFont("helvetica", "bold");
  doc.text(`du ${d1} au ${d2}`, L + W - 4, top + 27, { align: "right" });
  doc.setFont("helvetica", "normal");

  // Fonction / département et bloc d'informations du salarié.
  const y2 = top + headH + 4;
  const h2 = 34;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("FONCTION / DÉPARTEMENT", L + 1, y2 + 4);
  doc.setFont("helvetica", "normal");
  doc.text("Fonction", L + 8, y2 + 11);
  doc.setFont("helvetica", "bold");
  doc.text(e.jobTitle ?? "", L + 26, y2 + 11, { maxWidth: 46 });
  doc.setFont("helvetica", "normal");
  doc.text("Département", L + 8, y2 + 18);
  doc.setFont("helvetica", "bold");
  doc.text(e.department ?? "", L + 26, y2 + 18, { maxWidth: 46 });
  doc.line(L, y2 + 6, L + 75, y2 + 6);
  doc.line(L, y2 + 21, L + 75, y2 + 21);
  doc.rect(L + 6, y2 + 25, 44, 6);
  doc.text(`Ordre n° ${order}`, L + 9, y2 + 29.2);

  const bx = L + 75;
  const bw = W - 75;
  const colors = structureColors(emp.structure);
  doc.setFillColor(...colors.tint);
  doc.rect(bx, y2, bw, h2, "FD");
  doc.setFillColor(...colors.solid);
  doc.rect(bx, y2, bw, 6.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setTextColor(255, 255, 255);
  doc.text("INFORMATIONS", bx + bw / 2, y2 + 4.5, { align: "center" });
  doc.setTextColor(...PDF_COLORS.ink);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  const col2 = bx + bw / 2 + 2;
  const row = (label: string, value: string | null | undefined, x: number, yy: number, bold = false) => {
    doc.setFont("helvetica", "normal");
    doc.text(label, x, yy);
    if (value) {
      const labelW = doc.getTextWidth(label);
      const room = bw / 2 - labelW - 6;
      doc.setFont("helvetica", bold ? "bold" : "normal");
      // Valeur longue (n° de compte…) : on réduit la taille pour rester sur une ligne.
      let size = 7.8;
      while (size > 5.5 && (doc.getStringUnitWidth(value) * size) / doc.internal.scaleFactor > room) size -= 0.2;
      doc.setFontSize(size);
      doc.text(value, x + labelW + 2, yy, { maxWidth: room });
      doc.setFontSize(7.8);
    }
  };
  const r = (i: number) => y2 + 11 + i * 5.2;
  row("Matricule interne :", e.payrollMatricule, bx + 3, r(0), true);
  row("Nom :", `${e.lastName} ${e.firstName}`, bx + 3, r(1), true);
  row("N° de compte :", [e.bankName, e.bankAccount].filter(Boolean).join(" ") || "—", bx + 3, r(2));
  row("Contrat :", CONTRACT_TYPE_LABELS[p.snapshot.contract?.type] ?? "", bx + 3, r(3));
  row("Matricule CNPS :", e.cnpsNumber ?? "—", col2, r(0));
  row("Matricule pointage :", e.matricule, col2, r(1));
  row("Date d'embauche :", fr(e.hireDate) || "—", col2, r(2));
  row("Catégorie :", e.category ?? "—", col2, r(3), true);
  row("Échelon :", e.grade ?? "—", col2, r(4), true);

  // Tableau des gains et retenues.
  const m = (n: number | null | undefined) => (n == null ? "" : fmtMoney(n));
  const gains = p.lines.filter((l) => l.section === "GAIN" && !l.outOfGross);
  const benefits = p.lines.filter((l) => l.section === "BENEFIT");
  const outOfGross = p.lines.filter((l) => l.section === "GAIN" && l.outOfGross);
  const legal = p.lines.filter((l) => l.section === "DEDUCTION");
  const other = p.lines.filter((l) => l.section === "OTHER_DEDUCTION");
  type Row = { cells: string[]; bold?: boolean; muted?: number[] };
  const body: Row[] = [
    ...gains.map((l) => ({ cells: [l.label, m(l.base), l.rate ?? "", m(l.gain), ""] })),
    { cells: ["Total des gains", m(p.gross), "", m(p.gross), ""], bold: true },
    ...benefits.map((l) => ({ cells: [l.label, m(l.base), l.rate ?? "", m(l.gain), ""] })),
    { cells: ["Salaire taxable", "", "", m(p.taxable), `Salaire cotisable ${m(p.cnpsBase)}`], bold: true },
    { cells: ["", "", "", "", ""] },
    ...legal.map((l) => {
      const annual = l.code === "IRPP" && l.note?.startsWith("Base annuelle") ? l.note.replace("Base annuelle ", "") : "";
      return { cells: [l.label, l.code === "IRPP" && !l.deduction ? "" : m(l.base), l.rate === "barème" ? "Selon barème" : (l.rate ?? ""), annual.replace(/[  ]/g, " "), m(l.deduction)], muted: annual ? [3] : [] };
    }),
    ...other.map((l) => ({ cells: [l.label, m(l.base), l.rate ?? "", "", m(l.deduction)] })),
    { cells: ["Total des retenues", "", "", "", m(p.employeeDeductions)], bold: true },
    ...outOfGross.map((l) => ({ cells: [`${l.label} (hors salaire)`, "", "", m(l.gain), ""] })),
  ];
  autoTable(doc, {
    startY: y2 + h2 + 4,
    margin: { left: L, right: 210 - (L + W) },
    tableWidth: W,
    head: [["DÉSIGNATION", "BASES", "TAUX", "GAINS", "RETENUES"]],
    body: [...body.map((r) => r.cells), ["Net à payer / Net salary", "", "", "", m(p.net)]],
    theme: "grid",
    styles: { font: "helvetica", fontSize: 7.8, cellPadding: 1.1, textColor: PDF_COLORS.ink, lineColor: [60, 60, 60], lineWidth: 0.15 },
    headStyles: { fillColor: [255, 255, 255], textColor: PDF_COLORS.ink, fontStyle: "bold", halign: "center" },
    columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 27, halign: "right" }, 2: { cellWidth: 22, halign: "center" }, 3: { cellWidth: 30, halign: "right" }, 4: { halign: "right" } },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      const r = body[data.row.index];
      const isNet = data.row.index === body.length;
      if (r?.bold || isNet) data.cell.styles.fontStyle = "bold";
      if (isNet) data.cell.styles.fontSize = 9;
      if (r?.muted?.includes(data.column.index)) {
        data.cell.styles.textColor = PDF_COLORS.muted;
        data.cell.styles.fontStyle = "italic";
      }
      if (data.column.index === 2) data.cell.styles.fontSize = 6.8;
    },
  });

  let y = lastTableY(doc, 200) + 7;
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "bold");
  doc.text("Mode de paiement", L, y);
  doc.setFont("helvetica", "normal");
  doc.text(PAYMENT_METHOD_LABELS[e.paymentMethod] ?? "", L + 40, y);
  if (paymentDate) doc.text(`Date de paiement : ${fr(paymentDate)}`, L + W, y, { align: "right" });

  y += 18;
  doc.setFont("helvetica", "bold");
  doc.text("Le salarié (signature)", L, y);
  doc.text("Signature et cachet de l'employeur", L + W, y, { align: "right" });
  if (emp.signatoryName) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.text([emp.signatoryName, emp.signatoryTitle ?? ""].filter(Boolean).join(", "), L + W, y + 4, { align: "right" });
  }

  // Mentions : version, régularisation, statut provisoire.
  doc.setFontSize(6.8);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.setFont("helvetica", "normal");
  const notes = [
    `Bulletin de ${monthLabel(month)} · version ${p.version}${p.correctsId ? " (régularisation du bulletin précédent)" : ""}.`,
    "À conserver sans limitation de durée.",
  ];
  doc.text(notes.join(" "), L, 284);
  doc.setDrawColor(40);
  doc.rect(10, 10, 190, 278);

  if (p.status === "DRAFT") {
    doc.setTextColor(220, 38, 38);
    doc.setFontSize(46);
    doc.setFont("helvetica", "bold");
    const gs = (doc as unknown as { GState?: new (o: { opacity: number }) => unknown }).GState;
    if (gs) (doc as unknown as { setGState: (s: unknown) => void }).setGState(new gs({ opacity: 0.12 }));
    doc.text("PROVISOIRE", 105, 170, { align: "center", angle: 30 });
    if (gs) (doc as unknown as { setGState: (s: unknown) => void }).setGState(new gs({ opacity: 1 }));
  }
  doc.setTextColor(...PDF_COLORS.ink);
}

/** Un ou plusieurs bulletins dans un seul PDF (un bulletin par page). */
export async function payslipsPdf(batch: PayslipBatch): Promise<jsPDF> {
  const doc = await createPdf({ unit: "mm", format: "a4" });
  for (const [i, p] of batch.data.entries()) {
    if (i > 0) doc.addPage();
    await drawPayslip(doc, p, batch.period.month, batch.period.paymentDate ? batch.period.paymentDate.slice(0, 10) : null, i + 1);
  }
  return doc;
}

export async function downloadPayslips(batch: PayslipBatch, filename: string) {
  const doc = await payslipsPdf(batch);
  doc.save(filename);
}
