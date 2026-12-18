import { payrollRoute, json } from "@/lib/payroll/api";

export const GET = payrollRoute(async (_req, { db, access }) => {
  const data = await db.payrollEmployer.findMany({ where: { structure: { in: Object.keys(access) as never[] } }, orderBy: { structure: "asc" } });
  return json({ data });
});
