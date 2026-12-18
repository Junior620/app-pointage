import { payrollRoute, json } from "@/lib/payroll/api";
import { PayrollAccessError, PayrollRuleError } from "@/lib/payroll/access";
import { canAny } from "@/lib/payroll/rights";
import { createAuditLog } from "@/lib/audit";
import { rubricData, rubricSchema } from "@/lib/payroll/schemas";

export const GET = payrollRoute(async (_req, { db }) => {
  const data = await db.payrollRubric.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
  return json({ data });
});

/** Nouvelle rubrique, sans toucher au code (administrateur fonctionnel). */
export const POST = payrollRoute(async (req, ctx) => {
  if (!canAny(ctx.access, "settings")) throw new PayrollAccessError();
  const input = rubricSchema.parse(await req.json());
  if (await ctx.db.payrollRubric.findFirst({ where: { code: input.code } })) throw new PayrollRuleError("Ce code de rubrique existe déjà.");
  const rubric = await ctx.db.payrollRubric.create({ data: { ...rubricData(input), organizationId: ctx.org.id } });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "CREATE", entity: "PayrollRubric", entityId: rubric.id, after: rubric });
  return json({ data: rubric }, 201);
});
