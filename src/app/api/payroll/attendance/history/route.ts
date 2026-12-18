import { payrollRoute, json, parseMonth, employeeWithRight } from "@/lib/payroll/api";

/** Historique des corrections des présences paie d'un salarié sur un mois. */
export const GET = payrollRoute(async (req, ctx) => {
  const sp = req.nextUrl.searchParams;
  const employeeId = sp.get("employeeId") ?? "";
  const month = parseMonth(sp.get("month"));
  await employeeWithRight(ctx.db, ctx, employeeId, "view");
  const data = await ctx.db.auditLog.findMany({
    where: { entity: "PayrollAttendanceDay", entityId: { startsWith: `${employeeId}:${month}` } },
    include: { actor: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return json({ data });
});
