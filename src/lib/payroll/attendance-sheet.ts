/**
 * Présences paie : grille mensuelle saisie par la gestionnaire, pré-remplie à partir des pointages
 * WhatsApp, des autorisations d'absence et des missions approuvées. Lecture seule sur ces données :
 * le module paie n'écrit jamais dans attendance_records.
 */
import type { LeaveAbsenceCategory, PayrollDayCode, Structure } from "@prisma/client";
import type { Db, TenantScope } from "@/lib/tenant";
import { holidayKeys, isWeekend, keyOf, monthBounds, monthDays, utcDay, weekKey } from "./months";
import type { HsThreshold } from "./parameters";

const LEAVE_CODE: Partial<Record<LeaveAbsenceCategory, PayrollDayCode>> = {
  CONGES_ANNUELS: "CONGE_ANNUEL",
  MALADIE: "CONGE_MALADIE",
  MATERNITE_PATERNITE: "CONGE_MALADIE",
};

/** Salariés de la paie d'un employeur sur un mois : dossier paie, embauchés avant la fin du mois, pas sortis avant son début. */
export async function payrollEmployees(db: Db, structure: Structure, month: string) {
  const { start, end } = monthBounds(month);
  return db.employee.findMany({
    where: {
      structure,
      payrollProfile: {
        OR: [{ hireDate: null }, { hireDate: { lte: end } }],
        AND: [{ OR: [{ exitDate: null }, { exitDate: { gte: start } }] }],
      },
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      matricule: true,
      clocksIn: true,
      whatsappPhone: true,
      payrollProfile: { select: { payrollMatricule: true, hireDate: true, exitDate: true, situation: true, department: true, jobTitle: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

type Employee = Awaited<ReturnType<typeof payrollEmployees>>[number];

function inContract(e: Employee, key: string): boolean {
  const p = e.payrollProfile;
  if (p?.hireDate && key < keyOf(p.hireDate)) return false;
  if (p?.exitDate && key > keyOf(p.exitDate)) return false;
  return true;
}

/**
 * Pré-remplit les jours passés du mois (jusqu'à aujourd'hui). Ne remplace jamais une case saisie
 * ou corrigée à la main ; met à jour les cases encore pré-remplies.
 */
export async function prefillMonth({ db, organizationId }: TenantScope, structure: Structure, month: string, todayKey: string) {
  const employees = await payrollEmployees(db, structure, month);
  if (employees.length === 0) return { created: 0, updated: 0 };
  const ids = employees.map((e) => e.id);
  const { start, end } = monthBounds(month);
  const holidays = await holidayKeys(db, month);

  const [records, leaves, missions, existing] = await Promise.all([
    db.attendanceRecord.findMany({
      where: { employeeId: { in: ids }, date: { gte: start, lte: end } },
      select: { employeeId: true, date: true, finalStatus: true, checkInStatus: true, overtimeMinutes: true, overtimeStatus: true },
    }),
    db.leaveRequest.findMany({
      where: { employeeId: { in: ids }, status: "APPROVED", cancelledAt: null, startDate: { lte: end }, endDate: { gte: start } },
      select: { employeeId: true, startDate: true, endDate: true, absenceCategory: true },
    }),
    db.mission.findMany({
      where: { employeeId: { in: ids }, status: "APPROVED", cancelledAt: null, startDate: { lte: end }, endDate: { gte: start } },
      select: { employeeId: true, startDate: true, endDate: true },
    }),
    db.payrollAttendanceDay.findMany({
      where: { employeeId: { in: ids }, date: { gte: start, lte: end } },
      select: { id: true, employeeId: true, date: true, source: true, code: true, overtimeMinutes: true, note: true },
    }),
  ]);

  const recordAt = new Map(records.map((r) => [`${r.employeeId}|${keyOf(r.date)}`, r]));
  const existingAt = new Map(existing.map((d) => [`${d.employeeId}|${keyOf(d.date)}`, d]));
  const covers = (r: { startDate: Date; endDate: Date }, key: string) => keyOf(r.startDate) <= key && key <= keyOf(r.endDate);

  let created = 0;
  let updated = 0;
  for (const e of employees) {
    for (const key of monthDays(month)) {
      if (key > todayKey || !inContract(e, key)) continue;
      const prev = existingAt.get(`${e.id}|${key}`);
      if (prev?.source === "MANUAL") continue;

      const rec = recordAt.get(`${e.id}|${key}`);
      const approvedOt = rec?.overtimeStatus === "APPROVED" ? (rec.overtimeMinutes ?? 0) : 0;
      let code: PayrollDayCode;
      let note: string | null = null;
      const leave = leaves.find((l) => l.employeeId === e.id && covers(l, key));
      const mission = missions.find((m) => m.employeeId === e.id && covers(m, key));

      if (holidays.has(key)) code = "FERIE";
      else if (isWeekend(key)) code = "REPOS";
      else if (rec?.finalStatus === "MISSION" || (!rec && mission)) code = "MISSION";
      else if (rec?.finalStatus === "PERMISSION" || (!rec && leave)) code = (leave?.absenceCategory && LEAVE_CODE[leave.absenceCategory]) || "PERMISSION";
      else if (rec?.finalStatus === "ABSENT") code = "ABSENCE_INJUSTIFIEE";
      else if (rec) code = rec.checkInStatus === "LATE" ? "RETARD" : "PRESENT";
      else if (e.clocksIn && e.whatsappPhone) {
        code = "ABSENCE_INJUSTIFIEE";
        note = "Aucun pointage ce jour : à vérifier";
      } else code = "PRESENT";

      if (prev) {
        if (prev.code !== code || prev.overtimeMinutes !== approvedOt || prev.note !== note) {
          await db.payrollAttendanceDay.update({ where: { id: prev.id }, data: { code, overtimeMinutes: approvedOt, note } });
          updated++;
        }
      } else {
        await db.payrollAttendanceDay.create({
          data: { organizationId, employeeId: e.id, date: utcDay(key), code, overtimeMinutes: approvedOt, source: "PREFILL", note },
        });
        created++;
      }
    }
  }
  return { created, updated };
}

export type AttendanceSummary = {
  /** Jours du mois (calendrier) et jours ouvrés (hors week-ends et fériés). */
  calendarDays: number;
  workingDays: number;
  /** Jours ouvrés sans case saisie (comptés présents). */
  missingDays: number;
  counts: Partial<Record<PayrollDayCode, number>>;
  /** Jours ouvrés non rémunérés : codes non payés + jours hors contrat. */
  unpaidDays: number;
  outOfContractDays: number;
  /** Jours payés, au calendrier (affiché « jours effectifs » sur le bulletin). */
  effectiveDays: number;
  overtimeMinutes: number;
  /** Heures sup par rubrique (HS1, HS2, HS3, HS4). */
  overtimeHours: Record<string, number>;
};

type DayRow = { employeeId: string; date: Date; code: PayrollDayCode; overtimeMinutes: number };

/** Récapitulatif d'un mois pour un salarié, à partir des cases de la grille. */
export function summarize(
  month: string,
  holidays: Set<string>,
  days: DayRow[],
  contract: { hireDate: Date | null; exitDate: Date | null },
  unpaidCodes: PayrollDayCode[],
  hsThresholds: HsThreshold[],
  restRubric = "HS4"
): AttendanceSummary {
  const all = monthDays(month);
  const byKey = new Map(days.map((d) => [keyOf(d.date), d]));
  const working = all.filter((k) => !isWeekend(k) && !holidays.has(k));
  const hire = contract.hireDate ? keyOf(contract.hireDate) : null;
  const exit = contract.exitDate ? keyOf(contract.exitDate) : null;
  const outside = (k: string) => (hire !== null && k < hire) || (exit !== null && k > exit);

  const counts: Partial<Record<PayrollDayCode, number>> = {};
  let missing = 0;
  let unpaid = 0;
  let outOfContract = 0;
  let calendarUnpaid = 0;
  for (const k of all) {
    if (outside(k)) {
      calendarUnpaid++;
      if (working.includes(k)) outOfContract++;
      continue;
    }
    const d = byKey.get(k);
    if (d) counts[d.code] = (counts[d.code] ?? 0) + 1;
    if (!working.includes(k)) continue;
    if (!d) missing++;
    else if (unpaidCodes.includes(d.code)) {
      unpaid++;
      calendarUnpaid++;
    }
  }

  // Heures sup : en semaine par paliers hebdomadaires, repos et fériés à part.
  const weekly = new Map<string, number>();
  const overtimeHours: Record<string, number> = {};
  let overtimeMinutes = 0;
  for (const k of all) {
    const d = byKey.get(k);
    if (!d || !d.overtimeMinutes || outside(k)) continue;
    overtimeMinutes += d.overtimeMinutes;
    if (isWeekend(k) || holidays.has(k)) {
      overtimeHours[restRubric] = (overtimeHours[restRubric] ?? 0) + d.overtimeMinutes / 60;
      continue;
    }
    const wk = weekKey(k);
    let already = weekly.get(wk) ?? 0;
    let remaining = d.overtimeMinutes / 60;
    for (const t of hsThresholds) {
      if (remaining <= 0) break;
      const cap = t.upTo === null ? Infinity : t.upTo;
      const room = Math.max(0, cap - already);
      const take = Math.min(room, remaining);
      if (take > 0) {
        overtimeHours[t.rubric] = (overtimeHours[t.rubric] ?? 0) + take;
        already += take;
        remaining -= take;
      }
    }
    weekly.set(wk, already);
  }
  for (const r of Object.keys(overtimeHours)) overtimeHours[r] = Math.round(overtimeHours[r] * 100) / 100;

  return {
    calendarDays: all.length,
    workingDays: working.length,
    missingDays: missing,
    counts,
    unpaidDays: unpaid + outOfContract,
    outOfContractDays: outOfContract,
    effectiveDays: all.length - calendarUnpaid,
    overtimeMinutes,
    overtimeHours,
  };
}

export async function monthDayRows(db: Db, employeeIds: string[], month: string): Promise<DayRow[]> {
  const { start, end } = monthBounds(month);
  return db.payrollAttendanceDay.findMany({
    where: { employeeId: { in: employeeIds }, date: { gte: start, lte: end } },
    select: { employeeId: true, date: true, code: true, overtimeMinutes: true },
  });
}

export { holidayKeys };
