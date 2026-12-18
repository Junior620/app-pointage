import { z } from "zod";
import { STRUCTURE_CODES } from "@/lib/brand";
import { payrollRoute, json, parseStructure } from "@/lib/payroll/api";
import { PayrollAccessError, PayrollNotFoundError } from "@/lib/payroll/access";
import { createAuditLog } from "@/lib/audit";

/**
 * Accès paie : attribués par un administrateur de l'application. L'administrateur n'a pas besoin
 * d'un profil paie pour cela et ne voit aucun salaire sans en avoir un (cahier des charges §4).
 */
function assertAdmin(role: string) {
  if (role !== "ADMIN") throw new PayrollAccessError("Réservé aux administrateurs de l'application.");
}

export const GET = payrollRoute(
  async (_req, { db, session }) => {
    assertAdmin(session.role);
    const users = await db.user.findMany({
      where: { active: true },
      select: { id: true, name: true, email: true, role: true, payrollAccesses: { select: { structure: true, role: true } } },
      orderBy: [{ name: "asc" }],
    });
    return json({ data: users });
  },
  { allowWithoutAccess: true }
);

const schema = z.object({
  userId: z.string().min(1),
  structure: z.enum(STRUCTURE_CODES),
  role: z.enum(["GESTIONNAIRE", "ADMIN_FONCTIONNEL", "DAF", "DG", "LECTURE"]).nullable(),
});

export const PUT = payrollRoute(
  async (req, ctx) => {
    assertAdmin(ctx.session.role);
    const body = schema.parse(await req.json());
    const structure = parseStructure(ctx, body.structure);
    const user = await ctx.db.user.findFirst({ where: { id: body.userId } });
    if (!user) throw new PayrollNotFoundError("Utilisateur introuvable.");
    const before = await ctx.db.payrollAccess.findFirst({ where: { userId: user.id, structure } });
    if (body.role === null) {
      if (before) await ctx.db.payrollAccess.delete({ where: { id: before.id } });
    } else if (before) {
      await ctx.db.payrollAccess.update({ where: { id: before.id }, data: { role: body.role } });
    } else {
      await ctx.db.payrollAccess.create({ data: { organizationId: ctx.org.id, userId: user.id, structure, role: body.role } });
    }
    await createAuditLog(ctx.scope, {
      actorId: ctx.session.id,
      action: "PAYROLL_ACCESS",
      entity: "User",
      entityId: user.id,
      before: before ? { structure, role: before.role } : null,
      after: { structure, role: body.role },
    });
    return json({ ok: true });
  },
  { allowWithoutAccess: true }
);
