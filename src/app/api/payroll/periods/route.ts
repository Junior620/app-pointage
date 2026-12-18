import { z } from "zod";
import { payrollRoute, json, parseMonth, parseStructure } from "@/lib/payroll/api";
import { assertCan, PayrollRuleError } from "@/lib/payroll/access";
import { structuresWith } from "@/lib/payroll/rights";
import { findOrCreatePeriod } from "@/lib/payroll/period";
import { latestPerEmployee } from "@/lib/payroll/payslips";
import { createAuditLog } from "@/lib/audit";

/** Mois de paie des employeurs visibles, avec leurs totaux. */
export const GET = payrollRoute(async (req, ctx) => {
  const s = req.nextUrl.searchParams.get("structure");
  const structures = s ? [parseStructure(ctx, s)] : structuresWith(ctx.access, "view");
  if (s) assertCan(ctx.access, structures[0], "view");
  const periods = await ctx.db.payrollPeriod.findMany({
    where: { employer: { structure: { in: structures } } },
    include: {
      employer: { select: { id: true, structure: true, legalName: true } },
      payslips: { select: { employeeId: true, version: true, status: true, gross: true, net: true, employerCost: true, employerCharges: true, employeeDeductions: true } },
    },
    orderBy: [{ month: "desc" }],
    take: 120,
  });
  const data = periods.map(({ payslips, ...p }) => {
    const cur = latestPerEmployee(payslips);
    const sum = (k: "gross" | "net" | "employerCost" | "employerCharges" | "employeeDeductions") => cur.reduce((a, x) => a + x[k], 0);
    return { ...p, count: cur.length, gross: sum("gross"), net: sum("net"), employerCost: sum("employerCost"), employerCharges: sum("employerCharges"), employeeDeductions: sum("employeeDeductions") };
  });
  return json({ data });
});

/** Ouvre le mois de paie d'un employeur (s'il n'existe pas encore). */
export const POST = payrollRoute(async (req, ctx) => {
  const body = z.object({ structure: z.string(), month: z.string() }).parse(await req.json());
  const structure = parseStructure(ctx, body.structure);
  const month = parseMonth(body.month);
  assertCan(ctx.access, structure, "edit");
  const employer = await ctx.db.payrollEmployer.findFirst({ where: { structure } });
  if (!employer) throw new PayrollRuleError("Fiche employeur manquante pour cette société.");
  const existed = await ctx.db.payrollPeriod.findFirst({ where: { employerId: employer.id, month } });
  const period = await findOrCreatePeriod(ctx.scope, employer.id, month);
  if (!existed) await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "CREATE", entity: "PayrollPeriod", entityId: period.id, after: { structure, month } });
  return json({ data: period }, existed ? 200 : 201);
});
