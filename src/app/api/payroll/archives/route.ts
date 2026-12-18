import type { Prisma, Structure } from "@prisma/client";
import { payrollRoute, json, parseStructure } from "@/lib/payroll/api";
import { assertCan } from "@/lib/payroll/access";
import { structuresWith } from "@/lib/payroll/rights";

/** Recherche dans les archives : bulletins, pièces jointes et contrats (par société, nom, matricule, type, période). */
export const GET = payrollRoute(async (req, ctx) => {
  const sp = req.nextUrl.searchParams;
  const s = sp.get("structure");
  const structures: Structure[] = s && s !== "all" ? [parseStructure(ctx, s)] : structuresWith(ctx.access, "view");
  for (const st of structures) assertCan(ctx.access, st, "view");
  const type = sp.get("type") ?? "all";
  const from = sp.get("from") || "0000-01";
  const to = sp.get("to") || "9999-12";
  const q = sp.get("q")?.trim();
  const employee: Prisma.EmployeeWhereInput = {
    structure: { in: structures },
    ...(q && {
      OR: [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { matricule: { contains: q, mode: "insensitive" } },
        { payrollProfile: { payrollMatricule: { contains: q, mode: "insensitive" } } },
      ],
    }),
  };
  const fromDate = new Date(`${from}-01T00:00:00.000Z`);
  const toDate = new Date(`${to}-28T23:59:59.000Z`);
  const empSel = { select: { id: true, firstName: true, lastName: true, structure: true, payrollProfile: { select: { payrollMatricule: true } } } };

  const [payslips, documents, contracts] = await Promise.all([
    type === "all" || type === "payslip"
      ? ctx.db.payslip.findMany({
          where: { employee, status: { in: ["FINAL", "SUPERSEDED"] }, period: { month: { gte: from, lte: to } } },
          select: { id: true, version: true, status: true, net: true, finalizedAt: true, period: { select: { id: true, month: true } }, employee: empSel },
          orderBy: [{ period: { month: "desc" } }],
          take: 500,
        })
      : [],
    type === "all" || type === "document"
      ? ctx.db.payrollDocument.findMany({
          where: { employee, createdAt: { gte: fromDate, lte: toDate } },
          select: { id: true, type: true, name: true, createdAt: true, employee: empSel },
          orderBy: { createdAt: "desc" },
          take: 500,
        })
      : [],
    type === "all" || type === "contract"
      ? ctx.db.payrollContract.findMany({
          where: { employee, startDate: { lte: toDate }, OR: [{ endDate: null }, { endDate: { gte: fromDate } }] },
          select: { id: true, type: true, isAmendment: true, startDate: true, endDate: true, baseSalary: true, employee: empSel },
          orderBy: { startDate: "desc" },
          take: 500,
        })
      : [],
  ]);
  return json({ payslips, documents, contracts });
});
