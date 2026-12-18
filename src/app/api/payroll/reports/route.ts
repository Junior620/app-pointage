import type { Structure } from "@prisma/client";
import { payrollRoute, json, parseMonth, parseStructure } from "@/lib/payroll/api";
import { assertCan, logPayrollView } from "@/lib/payroll/access";
import { structuresWith } from "@/lib/payroll/rights";
import { latestPerEmployee } from "@/lib/payroll/payslips";
import type { PayLine } from "@/lib/payroll/engine";
import { DEDUCTION_CODES, EMPLOYER_CODES } from "@/lib/payroll/labels";


/**
 * États récapitulatifs alimentés par les bulletins : par société (états légaux distincts) et en
 * consolidé pour la Direction Générale. Par défaut, seules les paies validées sont comptées.
 */
export const GET = payrollRoute(async (req, ctx) => {
  const sp = req.nextUrl.searchParams;
  const from = parseMonth(sp.get("from"));
  const to = parseMonth(sp.get("to") ?? from);
  const s = sp.get("structure");
  const structures: Structure[] = s && s !== "all" ? [parseStructure(ctx, s)] : structuresWith(ctx.access, "view");
  for (const st of structures) assertCan(ctx.access, st, "view");
  const includeDrafts = sp.get("provisoires") === "1";

  const periods = await ctx.db.payrollPeriod.findMany({
    where: { month: { gte: from, lte: to }, employer: { structure: { in: structures } } },
    include: { employer: { select: { structure: true, legalName: true } }, payslips: { include: { employee: { select: { firstName: true, lastName: true } } } } },
    orderBy: [{ month: "asc" }],
  });

  const rows = periods.flatMap((p) => {
    const slips = latestPerEmployee(p.payslips).filter((x) => x.status === "FINAL" || includeDrafts);
    return slips.map((x) => {
      const lines = x.lines as unknown as PayLine[];
      const snap = x.snapshot as { employee?: { payrollMatricule?: string; department?: string | null; establishment?: string | null } };
      const amount = (code: string, field: "deduction" | "employer") => lines.filter((l) => l.code === code).reduce((a, l) => a + l[field], 0);
      const deductions = Object.fromEntries(DEDUCTION_CODES.map((c) => [c, amount(c, "deduction")]));
      const employer = Object.fromEntries(EMPLOYER_CODES.map((c) => [c, amount(c, "employer")]));
      return {
        structure: p.employer.structure,
        legalName: p.employer.legalName,
        month: p.month,
        periodStatus: p.status,
        status: x.status,
        employeeId: x.employeeId,
        name: `${x.employee.lastName} ${x.employee.firstName}`,
        payrollMatricule: snap.employee?.payrollMatricule ?? "",
        department: snap.employee?.department ?? null,
        establishment: snap.employee?.establishment ?? null,
        gross: x.gross,
        taxable: x.taxable,
        cnpsBase: x.cnpsBase,
        deductions,
        otherDeductions: lines.filter((l) => l.section === "OTHER_DEDUCTION").reduce((a, l) => a + l.deduction, 0),
        employeeDeductions: x.employeeDeductions,
        employer,
        otherEmployer: lines.filter((l) => l.section === "EMPLOYER" && !(EMPLOYER_CODES as readonly string[]).includes(l.code)).reduce((a, l) => a + l.employer, 0),
        employerCharges: x.employerCharges,
        net: x.net,
        employerCost: x.employerCost,
      };
    });
  });

  await logPayrollView(ctx.scope, ctx.session.id, "PayrollReport", `${from}:${to}`, { structures, rows: rows.length });
  return json({
    from,
    to,
    structures,
    periods: periods.map((p) => ({ structure: p.employer.structure, month: p.month, status: p.status })),
    rows,
  });
});
