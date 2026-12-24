import { payrollRoute, json } from "@/lib/payroll/api";
import { assertCan, PayrollNotFoundError, PayrollRuleError } from "@/lib/payroll/access";
import { hasOrderMarker } from "@/lib/payroll/transfer-order-docx";
import { createAuditLog } from "@/lib/audit";

const MAX_BYTES = 4 * 1024 * 1024;

/** Dépose (ou remplace) le papier à en-tête Word d'une société, utilisé pour les ordres de virement. */
export const PUT = payrollRoute(async (req, ctx, { id }) => {
  const employer = await ctx.db.payrollEmployer.findFirst({ where: { id } });
  if (!employer) throw new PayrollNotFoundError();
  assertCan(ctx.access, employer.structure, "settings");
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length > MAX_BYTES) throw new PayrollRuleError("Fichier trop lourd (4 Mo au plus).");
  const ok = await hasOrderMarker(data).catch(() => {
    throw new PayrollRuleError("Ce fichier n'est pas un document Word (.docx) lisible.");
  });
  if (!ok) throw new PayrollRuleError("Il manque le repère {{ordre}} dans ce document : écrivez-le à l'endroit où l'ordre de virement doit commencer.");

  const fileName = (req.nextUrl.searchParams.get("name") ?? "").trim().slice(0, 200) || "papier-en-tete.docx";
  const { structure } = employer;
  const existing = await ctx.db.payrollLetterhead.findFirst({ where: { structure }, select: { id: true, fileName: true } });
  if (existing) await ctx.db.payrollLetterhead.update({ where: { id: existing.id }, data: { fileName, data } });
  else await ctx.db.payrollLetterhead.create({ data: { organizationId: ctx.org.id, structure, fileName, data } });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "UPDATE", entity: "PayrollLetterhead", entityId: id, before: existing ? { fileName: existing.fileName } : null, after: { structure, fileName, bytes: data.length } });
  return json({ ok: true });
});
