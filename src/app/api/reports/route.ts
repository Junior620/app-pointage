import { NextRequest, NextResponse } from "next/server";
import { requireTenant, AuthUnavailableError, authUnavailableResponse } from "@/lib/auth";
import { Structure, type EmployeeKind } from "@prisma/client";
import { parseDateInputForDbDate, utcCalendarDayBounds } from "@/lib/utils";

export async function GET(request: NextRequest) {
  try {
    const { db } = await requireTenant(["HR", "ADMIN", "DG"]);
    const { searchParams } = request.nextUrl;

    const startDate = searchParams.get("dateFrom") || searchParams.get("startDate");
    const endDate = searchParams.get("dateTo") || searchParams.get("endDate");
    const service = searchParams.get("service")?.trim() || undefined;
    const structure = searchParams.get("structure")?.trim() || undefined;
    const search = searchParams.get("search")?.trim() || undefined;
    const employeeId = searchParams.get("employeeId")?.trim() || undefined;
    const kindParam = searchParams.get("kind");
    const kind: EmployeeKind | undefined = kindParam === "EMPLOYEE" || kindParam === "INTERN" ? kindParam : undefined;

    if (!startDate || !endDate) {
      return NextResponse.json({ error: "dateFrom et dateTo sont requis" }, { status: 400 });
    }

    const rangeFrom = parseDateInputForDbDate(startDate);
    const rangeTo = parseDateInputForDbDate(endDate);
    const fraudFrom = utcCalendarDayBounds(rangeFrom).dayStart;
    const fraudTo = utcCalendarDayBounds(rangeTo).dayEnd;

    const dateFilter = {
      date: { gte: rangeFrom, lte: rangeTo },
    };

    const employeeWhere = {
      ...(employeeId ? { id: employeeId } : { active: true, clocksIn: true }),
      ...(service && { service }),
      ...(structure && { structure: structure as Structure }),
      ...(kind && { kind }),
      ...(!employeeId &&
        search && {
          OR: [
            { firstName: { contains: search, mode: "insensitive" as const } },
            { lastName: { contains: search, mode: "insensitive" as const } },
            { matricule: { contains: search, mode: "insensitive" as const } },
          ],
        }),
    };

    const employees = await db.employee.findMany({
      where: employeeWhere,
      include: {
        attendances: { where: dateFilter },
        fraudAttempts: {
          where: { timestamp: { gte: fraudFrom, lte: fraudTo } },
        },
      },
    });

    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLate = 0;
    let totalOnTime = 0;
    let totalPermission = 0;
    let totalMission = 0;
    let totalMinutes = 0;
    let totalOvertime = 0;

    const dayMap = new Map<string, { present: number; absent: number; late: number; total: number }>();
    const serviceMap = new Map<string, { present: number; absent: number; late: number; totalMinutes: number }>();

    const byEmployee: Array<{
      id: string;
      matricule: string;
      name: string;
      service: string;
      structure: string;
      kind: string;
      presents: number;
      absents: number;
      retards: number;
      missions: number;
      permissions: number;
      totalHours: number;
      overtimeHours: number;
      totalDays: number;
      punctualityRate: number | null;
    }> = [];

    // Pour analytics heures sup
    const overtimeByServiceMinutes = new Map<string, number>();

    for (const emp of employees) {
      let empPresent = 0;
      let empAbsent = 0;
      let empLate = 0;
      let empOnTime = 0;
      let empPermission = 0;
      let empMission = 0;
      let empMinutes = 0;
      let empOvertime = 0;

      for (const att of emp.attendances) {
        const dayKey = att.date.toISOString().slice(0, 10);
        const day = dayMap.get(dayKey) || { present: 0, absent: 0, late: 0, total: 0 };
        day.total++;

        switch (att.finalStatus) {
          case "PRESENT": empPresent++; day.present++; break;
          case "ABSENT": empAbsent++; day.absent++; break;
          case "PERMISSION": empPermission++; day.present++; break;
          case "MISSION": empMission++; day.present++; break;
        }
        if (att.checkInStatus === "LATE") { empLate++; day.late++; }
        if (att.checkInStatus === "ON_TIME") empOnTime++;
        if (att.totalMinutes) empMinutes += att.totalMinutes;
        if (att.overtimeMinutes && (att.overtimeStatus === "APPROVED" || att.overtimeStatus === null))
          empOvertime += att.overtimeMinutes;

        dayMap.set(dayKey, day);
      }

      totalPresent += empPresent;
      totalAbsent += empAbsent;
      totalLate += empLate;
      totalOnTime += empOnTime;
      totalPermission += empPermission;
      totalMission += empMission;
      totalMinutes += empMinutes;
      totalOvertime += empOvertime;

      const empTotal = empPresent + empAbsent + empPermission + empMission;
      // Sans aucune arrivée pointée, le taux n'a pas de sens (et non 100 %).
      const empPunctuality = empOnTime + empLate > 0
        ? Math.round((empOnTime / (empOnTime + empLate)) * 100)
        : null;

      byEmployee.push({
        id: emp.id,
        matricule: emp.matricule,
        name: `${emp.lastName} ${emp.firstName}`,
        service: emp.service,
        structure: emp.structure,
        kind: emp.kind,
        presents: empPresent + empPermission + empMission,
        absents: empAbsent,
        retards: empLate,
        missions: empMission,
        permissions: empPermission,
        totalHours: Math.round((empMinutes / 60) * 10) / 10,
        overtimeHours: Math.round((empOvertime / 60) * 10) / 10,
        totalDays: empTotal,
        punctualityRate: empPunctuality,
      });

      const svc = serviceMap.get(emp.service) || {
        present: 0,
        absent: 0,
        late: 0,
        totalMinutes: 0,
      };
      svc.present += empPresent + empPermission + empMission;
      svc.absent += empAbsent;
      svc.late += empLate;
      svc.totalMinutes += empMinutes;
      serviceMap.set(emp.service, svc);

      const prevOt = overtimeByServiceMinutes.get(emp.service) ?? 0;
      overtimeByServiceMinutes.set(
        emp.service,
        prevOt + Math.round(empOvertime)
      );
    }

    const totalRecords = totalPresent + totalAbsent + totalPermission + totalMission;
    const presenceRate = totalRecords > 0
      ? Math.round(((totalPresent + totalPermission + totalMission) / totalRecords) * 100)
      : 0;
    const totalHours = Math.round((totalMinutes / 60) * 10) / 10;

    const dayNames: Record<number, string> = { 0: "Dim", 1: "Lun", 2: "Mar", 3: "Mer", 4: "Jeu", 5: "Ven", 6: "Sam" };
    const byDay = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, stats]) => {
        const d = new Date(date);
        const presenceRate = stats.total > 0 ? Math.round((stats.present / stats.total) * 100) : 0;
        return {
          date,
          dayName: dayNames[d.getDay()] || "",
          label: `${dayNames[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`,
          presenceRate,
          absences: stats.absent,
          retards: stats.late,
          total: stats.total,
        };
      });

    const byService = Array.from(serviceMap.entries()).map(([svc, stats]) => ({
      service: svc,
      presents: stats.present,
      absences: stats.absent,
      retards: stats.late,
      heures: Math.round((stats.totalMinutes / 60) * 10) / 10,
    }));

    const topPresents = [...byEmployee]
      .sort((a, b) => b.presents - a.presents)
      .slice(0, 5);

    const topRetards = [...byEmployee]
      .filter((e) => e.retards > 0)
      .sort((a, b) => b.retards - a.retards)
      .slice(0, 5);

    const topOvertime = [...byEmployee]
      .filter((e) => e.overtimeHours > 0)
      .sort((a, b) => b.overtimeHours - a.overtimeHours)
      .slice(0, 5);

    const overtimeIssuesRaw = await db.attendanceRecord.groupBy({
      by: ["employeeId"],
      where: {
        date: { gte: rangeFrom, lte: rangeTo },
        overtimeMinutes: { gt: 0 },
        overtimeStatus: { in: ["PENDING", "REJECTED"] },
      },
      _sum: { overtimeMinutes: true },
      _count: { id: true },
      orderBy: { _sum: { overtimeMinutes: "desc" } },
      take: 5,
    });

    const overtimeIssueEmployeeIds = overtimeIssuesRaw.map((r) => r.employeeId);
    const overtimeIssueEmployees =
      overtimeIssueEmployeeIds.length > 0
        ? await db.employee.findMany({
            where: { id: { in: overtimeIssueEmployeeIds } },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              matricule: true,
              service: true,
              structure: true,
            },
          })
        : [];
    const issueEmpMap = new Map(
      overtimeIssueEmployees.map((e) => [e.id, e])
    );

    const topOvertimeIssues = overtimeIssuesRaw
      .map((r) => {
        const emp = issueEmpMap.get(r.employeeId);
        if (!emp) return null;
        const minutes = r._sum.overtimeMinutes ?? 0;
        return {
          id: emp.id,
          matricule: emp.matricule,
          name: `${emp.lastName} ${emp.firstName}`,
          service: emp.service,
          structure: emp.structure,
          requests: r._count.id,
          overtimeHours: Math.round((minutes / 60) * 10) / 10,
        };
      })
      .filter(Boolean);

    const overtimeByService = Array.from(
      overtimeByServiceMinutes.entries()
    ).map(([svc, minutes]) => ({
      service: svc,
      overtimeHours: Math.round((minutes / 60) * 10) / 10,
    }));

    const services = await db.employee.findMany({
      where: { active: true },
      select: { service: true },
      distinct: ["service"],
    });

    return NextResponse.json({
      summary: {
        totalEmployees: employees.length,
        presenceRate,
        totalRetards: totalLate,
        totalAbsences: totalAbsent,
        totalHours,
        totalOvertimeHours: Math.round((totalOvertime / 60) * 10) / 10,
        avgPunctuality: totalOnTime + totalLate > 0
          ? Math.round((totalOnTime / (totalOnTime + totalLate)) * 100)
          : 0,
      },
      data: byEmployee,
      charts: { byDay, byService },
      rankings: { topPresents, topRetards, topOvertime, topOvertimeIssues },
      overtimeByService,
      services: services.map((s) => s.service).filter(Boolean),
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error instanceof AuthUnavailableError) return authUnavailableResponse();
      if (error.message === "Non authentifié") return NextResponse.json({ error: error.message }, { status: 401 });
      if (error.message === "Accès interdit") return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
