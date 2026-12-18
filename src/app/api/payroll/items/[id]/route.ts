import { z } from "zod";
import { payrollRoute, json, employeeWithRight, dateOrNull } from "@/lib/payroll/api";
import { PayrollNotFoundError } from "@/lib/payroll/access";
import { createAuditLog } from "@/lib/audit";

const patchSchema = z.object({
  amount: z.coerce.number().int().nullish(),
  rate: z.coerce.number().nullish(),
  quantity: z.coerce.number().nullish(),
  validTo: z.string().nullish(),
  note: z.string().nullish(),
});

async function load(ctx: Parameters<Parameters<typeof payrollRoute>[0]>[1], id: string) {
  const item = await ctx.db.payrollEmployeeItem.findFirst({ where: { id } });
  if (!item) throw new PayrollNotFoundError();
  await employeeWithRight(ctx.db, ctx, item.employeeId, "edit");
  return item;
}

/** Modifier ou arrêter un élément fixe (date de fin) : les bulletins déjà calculés gardent leur valeur. */
export const PATCH = payrollRoute(async (req, ctx, { id }) => {
  const before = await load(ctx, id);
  const input = patchSchema.parse(await req.json());
  const updated = await ctx.db.payrollEmployeeItem.update({
    where: { id },
    data: {
      ...(input.amount !== undefined && { amount: input.amount }),
      ...(input.rate !== undefined && { rate: input.rate }),
      ...(input.quantity !== undefined && { quantity: input.quantity }),
      ...(input.validTo !== undefined && { validTo: dateOrNull(input.validTo) }),
      ...(input.note !== undefined && { note: input.note?.trim() || null }),
    },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollEmployeeItem", entityId: id, before, after: updated });
  return json({ data: updated });
});

export const DELETE = payrollRoute(async (_req, ctx, { id }) => {
  const before = await load(ctx, id);
  await ctx.db.payrollEmployeeItem.delete({ where: { id } });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "DELETE", entity: "PayrollEmployeeItem", entityId: id, before });
  return json({ ok: true });
});
