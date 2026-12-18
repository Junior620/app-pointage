import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { payrollRoute, json } from "@/lib/payroll/api";
import { PayrollAccessError, PayrollRuleError } from "@/lib/payroll/access";
import { canAny } from "@/lib/payroll/rights";
import { EXTRA_PARAMETER_DEFS, PARAMETER_DEFS } from "@/lib/payroll/defaults";
import { createAuditLog } from "@/lib/audit";

/** Paramètres légaux, toutes versions (les anciennes restent pour les paies passées). */
export const GET = payrollRoute(async (_req, { db }) => {
  const rows = await db.payrollParameter.findMany({ orderBy: [{ key: "asc" }, { effectiveFrom: "desc" }] });
  const units = Object.fromEntries(PARAMETER_DEFS.map((d) => [d.key, d.unit]));
  return json({ data: rows.map((r) => ({ ...r, unit: units[r.key] ?? "barème" })), order: [...PARAMETER_DEFS.map((d) => d.key), ...EXTRA_PARAMETER_DEFS.map((d) => d.key)] });
});

const schema = z.object({
  key: z.string().min(1),
  value: z.coerce.number().nullish(),
  table: z.array(z.record(z.union([z.number(), z.string(), z.null()]))).nullish(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'effet requise"),
  source: z.string().max(200).nullish(),
});

/**
 * Nouvelle valeur datée d'un paramètre : la version précédente s'arrête la veille, elle reste
 * appliquée aux mois antérieurs. La nouvelle valeur est « à valider » jusqu'à confirmation.
 */
export const POST = payrollRoute(async (req, ctx) => {
  if (!canAny(ctx.access, "settings")) throw new PayrollAccessError();
  const input = schema.parse(await req.json());
  const { db } = ctx;
  const from = new Date(`${input.effectiveFrom}T00:00:00.000Z`);
  const current = await db.payrollParameter.findFirst({ where: { key: input.key }, orderBy: { effectiveFrom: "desc" } });
  if (!current) throw new PayrollRuleError("Paramètre inconnu.");
  if (input.value == null && !input.table) throw new PayrollRuleError("Indiquez une valeur ou un barème.");
  const same = await db.payrollParameter.findFirst({ where: { key: input.key, effectiveFrom: from } });
  const data = {
    value: input.value ?? null,
    table: (input.table ?? undefined) as Prisma.InputJsonValue | undefined,
    source: input.source || current.source,
    validated: false,
    validatedById: null,
    validatedAt: null,
  };
  let row;
  if (same) {
    row = await db.payrollParameter.update({ where: { id: same.id }, data });
  } else {
    if (from <= current.effectiveFrom) throw new PayrollRuleError("La date d'effet doit suivre celle de la valeur en vigueur (ou lui être égale pour la corriger).");
    await db.payrollParameter.update({ where: { id: current.id }, data: { effectiveTo: new Date(from.getTime() - 86_400_000) } });
    row = await db.payrollParameter.create({ data: { ...data, organizationId: ctx.org.id, key: input.key, label: current.label, effectiveFrom: from } });
  }
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: same ? "UPDATE" : "CREATE", entity: "PayrollParameter", entityId: row.id, before: same ?? current, after: row });
  return json({ data: row }, 201);
});
