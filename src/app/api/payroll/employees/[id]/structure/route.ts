import { z } from "zod";
import { payrollRoute, json, employeeWithRight, parseStructure } from "@/lib/payroll/api";
import { assertCan } from "@/lib/payroll/access";
import { changeEmployer } from "@/lib/payroll/transfer";

/** Change la société d'un salarié : il faut le droit de modifier les dossiers dans les deux sociétés. */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  const { structure: requested } = z.object({ structure: z.string() }).parse(await req.json());
  await employeeWithRight(ctx.db, ctx, id, "edit");
  const structure = parseStructure(ctx, requested);
  assertCan(ctx.access, structure, "edit");
  const payrollMatricule = await changeEmployer(ctx.scope, id, structure, ctx.session.id);
  return json({ data: { structure, payrollMatricule } });
});
