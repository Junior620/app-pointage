import { payrollRoute, json } from "@/lib/payroll/api";
import { structuresWith } from "@/lib/payroll/rights";
import { latestPerEmployee } from "@/lib/payroll/payslips";
import { currentMonthKey, currentStep, shiftMonth } from "@/lib/payroll/labels";
import { keyOf, utcDay } from "@/lib/payroll/months";
import { todayDate } from "@/lib/utils";

const DAY = 86_400_000;

/** Cotisations CNPS des bulletins : part salariale (PV) et part patronale (PF, PV, AT). */
function cnpsOf(slips: unknown[]): { cnpsEmployee: number; cnpsEmployer: number } {
  let cnpsEmployee = 0;
  let cnpsEmployer = 0;
  for (const lines of slips) {
    for (const l of (Array.isArray(lines) ? lines : []) as { code?: string; deduction?: number; employer?: number }[]) {
      if (!l.code?.startsWith("CNPS_")) continue;
      cnpsEmployee += l.deduction ?? 0;
      cnpsEmployer += l.employer ?? 0;
    }
  }
  return { cnpsEmployee, cnpsEmployer };
}

/** Tableau de bord RH et Direction (cahier des charges §3.7). */
export const GET = payrollRoute(async (_req, ctx) => {
  const { db } = ctx;
  const structures = structuresWith(ctx.access, "view");
  const today = todayDate();
  const todayKey = keyOf(today);
  const month = currentMonthKey(today);
  const yearStart = utcDay(`${month.slice(0, 4)}-01-01`);
  const monthStart = utcDay(`${month}-01`);
  const firstMonth = shiftMonth(month, -11);

  const [profiles, periods, onLeaveToday, unvalidated, contracts] = await Promise.all([
    db.payrollProfile.findMany({
      where: { employee: { structure: { in: structures } } },
      select: {
        situation: true,
        hireDate: true,
        exitDate: true,
        department: true,
        cnpsStatus: true,
        bankAccount: true,
        paymentMethod: true,
        employee: { select: { id: true, firstName: true, lastName: true, structure: true } },
      },
    }),
    db.payrollPeriod.findMany({
      where: { employer: { structure: { in: structures } }, month: { gte: firstMonth } },
      include: { employer: { select: { structure: true } }, payslips: { select: { employeeId: true, version: true, status: true, gross: true, net: true, employerCharges: true, employerCost: true, lines: true } } },
      orderBy: { month: "asc" },
    }),
    db.payrollAttendanceDay.findMany({
      where: { date: utcDay(todayKey), code: { in: ["CONGE_ANNUEL", "CONGE_MALADIE", "CONGE_TECHNIQUE", "PERMISSION", "ABSENCE_JUSTIFIEE", "ABSENCE_INJUSTIFIEE"] }, employee: { structure: { in: structures } } },
      select: { code: true, employee: { select: { firstName: true, lastName: true, structure: true } } },
    }),
    db.payrollParameter.count({ where: { validated: false } }),
    db.payrollContract.findMany({
      where: { employee: { structure: { in: structures }, payrollProfile: { situation: { not: "SORTI" } } }, OR: [{ endDate: { gte: today, lte: new Date(today.getTime() + 45 * DAY) } }, { trialEndDate: { gte: today, lte: new Date(today.getTime() + 20 * DAY) } }] },
      select: { type: true, endDate: true, trialEndDate: true, employee: { select: { id: true, firstName: true, lastName: true, structure: true } } },
      orderBy: { endDate: "asc" },
    }),
  ]);

  const present = profiles.filter((p) => p.situation !== "SORTI");
  const headcount = Object.fromEntries(structures.map((s) => [s, present.filter((p) => p.employee.structure === s).length]));
  const byDepartment: Record<string, number> = {};
  for (const p of present) byDepartment[p.department || "Non renseigné"] = (byDepartment[p.department || "Non renseigné"] ?? 0) + 1;
  const entries = profiles.filter((p) => p.hireDate && p.hireDate >= yearStart);
  const exits = profiles.filter((p) => p.exitDate && p.exitDate >= yearStart);

  const trend = periods.map((p) => {
    const cur = latestPerEmployee(p.payslips);
    return {
      structure: p.employer.structure,
      month: p.month,
      status: p.status,
      count: cur.length,
      gross: cur.reduce((a, x) => a + x.gross, 0),
      employerCharges: cur.reduce((a, x) => a + x.employerCharges, 0),
      employerCost: cur.reduce((a, x) => a + x.employerCost, 0),
      net: cur.reduce((a, x) => a + x.net, 0),
      ...cnpsOf(cur.map((x) => x.lines)),
    };
  });
  const statusCount: Record<string, number> = {};
  for (const p of periods) statusCount[currentStep(p.status)] = (statusCount[currentStep(p.status)] ?? 0) + 1;

  const alerts = [
    ...contracts.flatMap((c) => {
      const name = `${c.employee.lastName} ${c.employee.firstName}`;
      const out: { kind: string; employeeId: string; label: string; date: string }[] = [];
      if (c.endDate && c.endDate >= today) out.push({ kind: "contract", employeeId: c.employee.id, label: `${name} : fin de ${c.type}`, date: keyOf(c.endDate) });
      if (c.trialEndDate && c.trialEndDate >= today) out.push({ kind: "trial", employeeId: c.employee.id, label: `${name} : fin de période d'essai`, date: keyOf(c.trialEndDate) });
      return out;
    }),
    ...present
      .filter((p) => p.cnpsStatus !== "IMMATRICULE")
      .map((p) => ({ kind: "cnps", employeeId: p.employee.id, label: `${p.employee.lastName} ${p.employee.firstName} : immatriculation CNPS à compléter`, date: "" })),
    ...present
      .filter((p) => p.paymentMethod === "VIREMENT" && !p.bankAccount)
      .map((p) => ({ kind: "bank", employeeId: p.employee.id, label: `${p.employee.lastName} ${p.employee.firstName} : coordonnées bancaires manquantes`, date: "" })),
  ];

  return json({
    month,
    structures,
    headcount,
    total: present.length,
    byDepartment,
    entries: { year: entries.length, month: entries.filter((p) => p.hireDate! >= monthStart).length },
    exits: { year: exits.length, month: exits.filter((p) => p.exitDate! >= monthStart).length },
    onLeaveToday: onLeaveToday.map((d) => ({ code: d.code, name: `${d.employee.lastName} ${d.employee.firstName}`, structure: d.employee.structure })),
    trend,
    statusCount,
    alerts,
    unvalidatedParameters: unvalidated,
  });
});
