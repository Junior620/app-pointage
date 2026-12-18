import { z } from "zod";
import { payrollRoute, json, parseMonth, parseStructure, employeeWithRight } from "@/lib/payroll/api";
import { assertCan } from "@/lib/payroll/access";
import { can } from "@/lib/payroll/rights";
import { holidayKeys, isWeekend, keyOf, monthDays, utcDay } from "@/lib/payroll/months";
import { monthDayRows, payrollEmployees, prefillMonth, summarize } from "@/lib/payroll/attendance-sheet";
import { loadParams } from "@/lib/payroll/parameters";
import { assertMonthEditable } from "@/lib/payroll/period";
import { DAY_CODE_ORDER } from "@/lib/payroll/labels";
import { createAuditLog } from "@/lib/audit";
import { todayDate } from "@/lib/utils";

/** Grille mensuelle des présences paie d'un employeur, avec le récapitulatif par salarié. */
export const GET = payrollRoute(async (req, ctx) => {
  const sp = req.nextUrl.searchParams;
  const structure = parseStructure(ctx, sp.get("structure"));
  const month = parseMonth(sp.get("month"));
  assertCan(ctx.access, structure, "view");
  const { db } = ctx;

  const employees = await payrollEmployees(db, structure, month);
  const holidays = await holidayKeys(db, month);
  const rows = await monthDayRows(db, employees.map((e) => e.id), month);
  const detail = await db.payrollAttendanceDay.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, date: { gte: utcDay(`${month}-01`), lte: utcDay(monthDays(month).at(-1)!) } },
    select: { employeeId: true, date: true, code: true, overtimeMinutes: true, source: true, note: true },
  });
  const period = await db.payrollPeriod.findFirst({ where: { month, employer: { structure } }, select: { id: true, status: true } });
  let rules: Awaited<ReturnType<typeof loadParams>> | null = null;
  try {
    rules = await loadParams(db, monthDays(month).at(-1)!);
  } catch {
    rules = null;
  }

  const data = employees.map((e) => {
    const cells: Record<string, { code: string; overtimeMinutes: number; source: string; note: string | null }> = {};
    for (const d of detail.filter((x) => x.employeeId === e.id)) cells[keyOf(d.date)] = { code: d.code, overtimeMinutes: d.overtimeMinutes, source: d.source, note: d.note };
    const summary = rules
      ? summarize(month, holidays, rows.filter((r) => r.employeeId === e.id), { hireDate: e.payrollProfile?.hireDate ?? null, exitDate: e.payrollProfile?.exitDate ?? null }, rules.unpaidCodes, rules.hsThresholds)
      : null;
    return {
      id: e.id,
      name: `${e.lastName} ${e.firstName}`,
      payrollMatricule: e.payrollProfile?.payrollMatricule ?? "",
      department: e.payrollProfile?.department ?? null,
      clocksIn: e.clocksIn && !!e.whatsappPhone,
      hireDate: e.payrollProfile?.hireDate ? keyOf(e.payrollProfile.hireDate) : null,
      exitDate: e.payrollProfile?.exitDate ? keyOf(e.payrollProfile.exitDate) : null,
      cells,
      summary,
    };
  });

  return json({
    month,
    structure,
    today: keyOf(todayDate()),
    days: monthDays(month).map((key) => ({ key, weekday: utcDay(key).getUTCDay(), holiday: holidays.has(key), weekend: isWeekend(key) })),
    employees: data,
    period,
    canEdit: can(ctx.access, structure, "edit") && (!period || period.status === "PREPARATION"),
    unpaidCodes: rules?.unpaidCodes ?? [],
  });
});

/** Pré-remplit le mois depuis les pointages, autorisations et missions (cases manuelles conservées). */
export const POST = payrollRoute(async (req, ctx) => {
  const body = z.object({ structure: z.string(), month: z.string() }).parse(await req.json());
  const structure = parseStructure(ctx, body.structure);
  const month = parseMonth(body.month);
  assertCan(ctx.access, structure, "edit");
  await assertMonthEditable(ctx.db, structure, month);
  const res = await prefillMonth(ctx.scope, structure, month, keyOf(todayDate()));
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "PAYROLL_PREFILL", entity: "PayrollAttendance", entityId: `${structure}:${month}`, after: res });
  return json(res);
});

const cellSchema = z.object({
  employeeId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  code: z.enum(DAY_CODE_ORDER as [string, ...string[]]),
  overtimeMinutes: z.coerce.number().int().min(0).max(24 * 60).optional(),
  note: z.string().max(300).nullish(),
});

/** Saisie ou correction de cases (une ou plusieurs) ; chaque changement est journalisé. */
export const PUT = payrollRoute(async (req, ctx) => {
  const { cells } = z.object({ cells: z.array(cellSchema).min(1).max(800) }).parse(await req.json());
  const { db } = ctx;
  const checked = new Set<string>();
  let saved = 0;
  for (const c of cells) {
    const employee = await employeeWithRight(db, ctx, c.employeeId, "edit");
    const lockKey = `${employee.structure}:${c.date.slice(0, 7)}`;
    if (!checked.has(lockKey)) {
      await assertMonthEditable(db, employee.structure, c.date.slice(0, 7));
      checked.add(lockKey);
    }
    const date = utcDay(c.date);
    const before = await db.payrollAttendanceDay.findFirst({ where: { employeeId: c.employeeId, date } });
    const data = {
      code: c.code as never,
      overtimeMinutes: c.overtimeMinutes ?? before?.overtimeMinutes ?? 0,
      note: c.note === undefined ? (before?.note ?? null) : c.note?.trim() || null,
      source: "MANUAL" as const,
      updatedById: ctx.session.id,
    };
    if (before && before.code === data.code && before.overtimeMinutes === data.overtimeMinutes && before.note === data.note && before.source === "MANUAL") continue;
    if (before) await db.payrollAttendanceDay.update({ where: { id: before.id }, data });
    else await db.payrollAttendanceDay.create({ data: { ...data, organizationId: ctx.org.id, employeeId: c.employeeId, date } });
    await createAuditLog(ctx.scope, {
      actorId: ctx.session.id,
      action: before ? "UPDATE" : "CREATE",
      entity: "PayrollAttendanceDay",
      entityId: `${c.employeeId}:${c.date}`,
      before: before ? { code: before.code, overtimeMinutes: before.overtimeMinutes, note: before.note, source: before.source } : null,
      after: { code: data.code, overtimeMinutes: data.overtimeMinutes, note: data.note },
    });
    saved++;
  }
  return json({ saved });
});
