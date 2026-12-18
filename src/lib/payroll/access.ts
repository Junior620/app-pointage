import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Structure } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuthUnavailableError, authUnavailableResponse, requireTenant } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { can, type PayrollAccessMap, type PayrollAction } from "./rights";

/** Accès refusé par le profil paie (403). */
export class PayrollAccessError extends Error {
  constructor(message = "Vous n'avez pas ce droit dans l'espace Paie.") {
    super(message);
    this.name = "PayrollAccessError";
  }
}

/** Règle métier non respectée : période clôturée, étape non autorisée… (409). */
export class PayrollRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayrollRuleError";
  }
}

export class PayrollNotFoundError extends Error {
  constructor(message = "Élément introuvable.") {
    super(message);
    this.name = "PayrollNotFoundError";
  }
}

export async function getPayrollAccess(userId: string): Promise<PayrollAccessMap> {
  const rows = await prisma.payrollAccess.findMany({ where: { userId }, select: { structure: true, role: true } });
  return Object.fromEntries(rows.map((r) => [r.structure, r.role])) as PayrollAccessMap;
}

export async function isPayrollEnabled(organizationId: string): Promise<boolean> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { payrollEnabled: true } });
  return !!org?.payrollEnabled;
}

/**
 * Session + accès cloisonné + profils paie de l'utilisateur. Refuse si la paie n'est pas activée
 * pour l'entreprise ou si l'utilisateur n'a aucun profil paie (sauf `allowWithoutAccess`, pour
 * l'ADMIN qui attribue les accès sans voir les salaires).
 */
export async function requirePayroll(opts: { allowWithoutAccess?: boolean } = {}) {
  const ctx = await requireTenant(["HR", "ADMIN", "DG", "DAF"]);
  if (!(await isPayrollEnabled(ctx.org.id))) throw new PayrollAccessError("L'espace Paie n'est pas activé pour cette entreprise.");
  const access = await getPayrollAccess(ctx.session.id);
  if (!opts.allowWithoutAccess && Object.keys(access).length === 0) throw new PayrollAccessError("Aucun accès paie n'est attribué à votre compte.");
  return { ...ctx, access };
}

export function assertCan(access: PayrollAccessMap, structure: Structure | string, action: PayrollAction) {
  if (!can(access, structure, action)) throw new PayrollAccessError();
}

/** Journal des consultations de données salariales (cahier des charges §4, §8). */
export async function logPayrollView(
  scope: Parameters<typeof createAuditLog>[0],
  actorId: string,
  entity: string,
  entityId: string,
  detail?: unknown
) {
  await createAuditLog(scope, { actorId, action: "VIEW", entity, entityId, after: detail });
}

/** Réponse d'erreur commune aux routes /api/payroll. */
export function payrollErrorResponse(error: unknown) {
  if (error instanceof AuthUnavailableError) return authUnavailableResponse();
  if (error instanceof PayrollAccessError) return NextResponse.json({ error: error.message }, { status: 403 });
  if (error instanceof PayrollRuleError) return NextResponse.json({ error: error.message }, { status: 409 });
  if (error instanceof PayrollNotFoundError) return NextResponse.json({ error: error.message }, { status: 404 });
  if (error instanceof ZodError) {
    const first = error.issues[0];
    return NextResponse.json({ error: first?.message ?? "Données invalides", details: error.flatten() }, { status: 400 });
  }
  if (error instanceof Error) {
    if (error.message === "Non authentifié") return NextResponse.json({ error: error.message }, { status: 401 });
    if (error.message === "Accès interdit") return NextResponse.json({ error: error.message }, { status: 403 });
  }
  console.error("[payroll]", error);
  return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
}
