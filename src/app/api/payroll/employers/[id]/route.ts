import { z } from "zod";
import { payrollRoute, json, emptyToNull } from "@/lib/payroll/api";
import { assertCan, PayrollNotFoundError } from "@/lib/payroll/access";
import { createAuditLog } from "@/lib/audit";

const schema = z.object({
  legalName: z.string().min(1, "La raison sociale est requise"),
  address: z.string().nullish(),
  city: z.string().nullish(),
  phone: z.string().nullish(),
  email: z.string().nullish(),
  taxNumber: z.string().nullish(),
  tradeRegister: z.string().nullish(),
  cnpsNumber: z.string().nullish(),
  bankName: z.string().nullish(),
  bankAccount: z.string().nullish(),
  establishments: z.string().nullish(),
  atRate: z.coerce.number().min(0).max(20),
  signatoryName: z.string().nullish(),
  signatoryTitle: z.string().nullish(),
  matriculePrefix: z.string().min(1).max(10).regex(/^[A-Z0-9]+$/, "Préfixe : lettres majuscules et chiffres"),
});

export const PATCH = payrollRoute(async (req, ctx, { id }) => {
  const employer = await ctx.db.payrollEmployer.findFirst({ where: { id } });
  if (!employer) throw new PayrollNotFoundError();
  assertCan(ctx.access, employer.structure, "settings");
  const data = emptyToNull(schema.parse(await req.json()));
  const updated = await ctx.db.payrollEmployer.update({ where: { id }, data });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollEmployer", entityId: id, before: employer, after: updated });
  return json({ data: updated });
});
