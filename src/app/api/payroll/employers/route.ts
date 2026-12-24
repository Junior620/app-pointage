import { payrollRoute, json } from "@/lib/payroll/api";

export const GET = payrollRoute(async (_req, { db, access }) => {
  const structures = Object.keys(access) as never[];
  const rows = await db.payrollEmployer.findMany({ where: { structure: { in: structures } }, orderBy: { structure: "asc" } });
  const letterheads = await db.payrollLetterhead.findMany({ where: { structure: { in: structures } }, select: { structure: true, fileName: true, updatedAt: true } });
  const data = rows.map((e) => ({ ...e, letterhead: letterheads.find((l) => l.structure === e.structure) ?? null }));
  return json({ data });
});
