import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import type { Prisma, Structure } from "@prisma/client";
import { payrollRoute, json } from "@/lib/payroll/api";
import { PayrollRuleError } from "@/lib/payroll/access";
import { can, canAny } from "@/lib/payroll/rights";
import { PayrollAccessError } from "@/lib/payroll/access";
import { IMPORT_COLUMNS, cellDate, headerKey, parseContractType, parsePayment, type ImportRow } from "@/lib/payroll/import";
import { nextPayrollMatricule } from "@/lib/payroll/matricule";
import { generateUniqueMatricule } from "@/lib/employee-matricule";
import { listOrgServices, normalizeService } from "@/lib/services";
import { createAuditLog } from "@/lib/audit";
import { EXPORT_ACCENT_HEX } from "@/lib/brand";

/** Modèle Excel à remplir pour l'import initial. */
export const GET = payrollRoute(async (_req, ctx) => {
  if (!canAny(ctx.access, "edit")) throw new PayrollAccessError();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Salariés");
  ws.columns = IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${EXPORT_ACCENT_HEX.slice(1)}` } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const notes = wb.addWorksheet("Mode d'emploi");
  notes.columns = [{ header: "Colonne", width: 28 }, { header: "Obligatoire", width: 12 }, { header: "Précision", width: 70 }];
  notes.getRow(1).font = { bold: true };
  for (const c of IMPORT_COLUMNS) {
    notes.addRow([c.header, "required" in c && c.required ? "oui" : "", ("hint" in c && c.hint) || ("date" in c && c.date ? "Date JJ/MM/AAAA" : "number" in c && c.number ? "Montant en FCFA" : "")]);
  }
  notes.addRow([]);
  notes.addRow(["Un employé déjà présent dans Pointage RH (même matricule pointage) reçoit seulement son dossier paie."]);
  notes.addRow(["Les autres sont créés « sans pointage » : ils n'apparaissent pas dans les statistiques de présence WhatsApp."]);
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="modele-import-salaries-paie.xlsx"',
    },
  });
});

type RowReport = { row: number; name: string; status: "created" | "linked" | "skipped" | "error"; message?: string; payrollMatricule?: string };

/** Import : `?verifier=1` contrôle le fichier sans rien enregistrer. */
export const POST = payrollRoute(async (req, ctx) => {
  if (!canAny(ctx.access, "edit")) throw new PayrollAccessError();
  const dryRun = req.nextUrl.searchParams.get("verifier") === "1";
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new PayrollRuleError("Fichier Excel requis.");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer);
  } catch {
    throw new PayrollRuleError("Fichier illisible : utilisez le modèle Excel (.xlsx).");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new PayrollRuleError("Le fichier ne contient aucune feuille.");

  const keys: (ReturnType<typeof headerKey>)[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => (keys[col] = headerKey(String(cell.text ?? ""))));
  if (!keys.includes("lastName") || !keys.includes("structure")) throw new PayrollRuleError("En-têtes non reconnus : utilisez le modèle Excel.");

  const rows: { n: number; data: ImportRow; raw: Record<string, unknown> }[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const data: ImportRow = {};
    const raw: Record<string, unknown> = {};
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const k = keys[col];
      if (!k) return;
      raw[k] = cell.value;
      data[k] = String(cell.text ?? "").trim();
    });
    if (Object.values(data).some((v) => v)) rows.push({ n, data, raw });
  });
  if (rows.length === 0) throw new PayrollRuleError("Aucune ligne à importer.");
  if (rows.length > 500) throw new PayrollRuleError("500 lignes au plus par import.");

  const { db, org, session, scope } = ctx;
  const services = await listOrgServices(db);
  const report: RowReport[] = [];

  for (const { n, data, raw } of rows) {
    const name = `${data.lastName ?? ""} ${data.firstName ?? ""}`.trim() || `Ligne ${n}`;
    try {
      const structure = (data.structure ?? "").toUpperCase() as Structure;
      if (!org.structures.includes(structure)) throw new Error(`Société inconnue « ${data.structure ?? ""} »`);
      if (!can(ctx.access, structure, "edit")) throw new Error("Pas de droit de saisie pour cette société");
      if (!data.lastName || !data.firstName) throw new Error("Nom et prénom requis");
      const contractType = data.contractType ? parseContractType(data.contractType) : undefined;
      if (data.contractType && !contractType) throw new Error(`Type de contrat inconnu « ${data.contractType} »`);
      const baseSalary = data.baseSalary ? Number(String(raw.baseSalary ?? data.baseSalary).replace(/[\s  ]/g, "")) : null;
      if (baseSalary !== null && (!Number.isFinite(baseSalary) || baseSalary < 0)) throw new Error("Salaire de base invalide");
      const contractStart = cellDate(raw.contractStart) ?? cellDate(raw.hireDate);
      if (baseSalary !== null && !contractStart) throw new Error("Date de début du contrat (ou d'embauche) requise avec le salaire");

      let employee = data.matricule ? await db.employee.findFirst({ where: { matricule: data.matricule } }) : null;
      if (data.matricule && !employee) throw new Error(`Matricule pointage « ${data.matricule} » introuvable`);
      if (employee && employee.structure !== structure) throw new Error("Le matricule pointage appartient à une autre société");
      if (employee && (await db.payrollProfile.findFirst({ where: { employeeId: employee.id } }))) {
        report.push({ row: n, name, status: "skipped", message: "Dossier paie déjà ouvert" });
        continue;
      }
      if (!data.service && !employee) throw new Error("Service requis pour un nouveau salarié");
      if (dryRun) {
        report.push({ row: n, name, status: employee ? "linked" : "created" });
        continue;
      }
      const linked = !!employee;
      if (!employee) {
        const service = normalizeService(data.service!, services);
        employee = await db.employee.create({
          data: {
            organizationId: org.id,
            firstName: data.firstName,
            lastName: data.lastName,
            service,
            structure,
            matricule: await generateUniqueMatricule(db, service, structure),
            clocksIn: false,
          },
        });
      }
      const d = (k: string) => {
        const v = cellDate(raw[k]);
        return v ? new Date(`${v}T00:00:00.000Z`) : null;
      };
      const payrollMatricule = await nextPayrollMatricule(db, structure, { department: data.department || employee.service, hireDate: d("hireDate") });
      await db.payrollProfile.create({
        data: {
          organizationId: org.id,
          employeeId: employee.id,
          payrollMatricule,
          gender: data.gender || null,
          birthDate: d("birthDate"),
          birthPlace: data.birthPlace || null,
          phone: data.phone || null,
          address: data.address || null,
          emergencyName: data.emergencyName || null,
          emergencyPhone: data.emergencyPhone || null,
          jobTitle: data.jobTitle || null,
          department: data.department || null,
          establishment: data.establishment || null,
          managerName: data.managerName || null,
          category: data.category || null,
          grade: data.grade || null,
          hireDate: d("hireDate"),
          cnpsNumber: data.cnpsNumber || null,
          cnpsStatus: data.cnpsNumber ? "IMMATRICULE" : "EN_COURS",
          bankName: data.bankName || null,
          bankAccount: data.bankAccount || null,
          paymentMethod: parsePayment(data.paymentMethod) ?? "VIREMENT",
        },
      });
      if (baseSalary !== null && contractStart) {
        const contract: Prisma.PayrollContractUncheckedCreateInput = {
          organizationId: org.id,
          employeeId: employee.id,
          type: contractType ?? "CDI",
          startDate: new Date(`${contractStart}T00:00:00.000Z`),
          endDate: d("contractEnd"),
          trialEndDate: d("trialEnd"),
          jobTitle: data.jobTitle || null,
          category: data.category || null,
          grade: data.grade || null,
          baseSalary: Math.round(baseSalary),
          sursalaire: data.sursalaire ? Math.round(Number(String(raw.sursalaire ?? data.sursalaire).replace(/[\s  ]/g, "")) || 0) : 0,
          createdById: session.id,
          reason: "Import initial",
        };
        await db.payrollContract.create({ data: contract });
      }
      report.push({ row: n, name, status: linked ? "linked" : "created", payrollMatricule });
    } catch (e) {
      report.push({ row: n, name, status: "error", message: e instanceof Error ? e.message : "Erreur" });
    }
  }
  if (!dryRun) {
    await createAuditLog(scope, {
      actorId: session.id,
      action: "PAYROLL_IMPORT",
      entity: "PayrollProfile",
      entityId: file.name.slice(0, 100),
      after: { rows: rows.length, created: report.filter((r) => r.status === "created").length, linked: report.filter((r) => r.status === "linked").length },
    });
  }
  return json({ dryRun, report });
});
