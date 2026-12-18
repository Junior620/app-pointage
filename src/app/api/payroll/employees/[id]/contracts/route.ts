import type { Prisma } from "@prisma/client";
import { payrollRoute, json, employeeWithRight } from "@/lib/payroll/api";
import { contractSchema, toDbFields } from "@/lib/payroll/schemas";
import { createAuditLog } from "@/lib/audit";

/** Nouveau contrat ou avenant : l'ancien reste dans l'historique (cahier des charges §3.1). */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  await employeeWithRight(ctx.db, ctx, id, "edit");
  const input = contractSchema.parse(await req.json());
  const contract = await ctx.db.payrollContract.create({
    data: { ...(toDbFields(input) as Prisma.PayrollContractUncheckedCreateInput), organizationId: ctx.org.id, employeeId: id, createdById: ctx.session.id },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: input.isAmendment ? "AMENDMENT" : "CREATE", entity: "PayrollContract", entityId: contract.id, after: contract });
  return json({ data: contract }, 201);
});
