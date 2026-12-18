import { NextRequest, NextResponse } from "next/server";
import type { Structure } from "@prisma/client";
import { STRUCTURE_CODES } from "@/lib/brand";
import type { Db } from "@/lib/tenant";
import { assertCan, payrollErrorResponse, PayrollNotFoundError, PayrollRuleError, requirePayroll } from "./access";
import { MONTH_RE } from "./labels";
import type { PayrollAction } from "./rights";

export type PayrollCtx = Awaited<ReturnType<typeof requirePayroll>>;
type RouteParams = { params: Promise<Record<string, string>> };

/** Route /api/payroll : contexte paie, erreurs converties en réponses JSON. */
export function payrollRoute(
  handler: (req: NextRequest, ctx: PayrollCtx, params: Record<string, string>) => Promise<Response>,
  opts: { allowWithoutAccess?: boolean } = {}
) {
  return async (req: NextRequest, route: RouteParams) => {
    try {
      const ctx = await requirePayroll(opts);
      const params = route?.params ? await route.params : {};
      return await handler(req, ctx, params);
    } catch (error) {
      return payrollErrorResponse(error);
    }
  };
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function parseStructure(ctx: PayrollCtx, value: string | null | undefined): Structure {
  if (!value || !(STRUCTURE_CODES as readonly string[]).includes(value) || !ctx.org.structures.includes(value as Structure)) {
    throw new PayrollRuleError("Société inconnue.");
  }
  return value as Structure;
}

export function parseMonth(value: string | null | undefined): string {
  if (!value || !MONTH_RE.test(value)) throw new PayrollRuleError("Mois invalide (attendu AAAA-MM).");
  return value;
}

/** Employé de l'entreprise, avec contrôle du droit sur sa structure. */
export async function employeeWithRight(db: Db, ctx: PayrollCtx, employeeId: string, action: PayrollAction) {
  const employee = await db.employee.findFirst({ where: { id: employeeId } });
  if (!employee) throw new PayrollNotFoundError("Salarié introuvable.");
  assertCan(ctx.access, employee.structure, action);
  return employee;
}

export async function periodWithRight(db: Db, ctx: PayrollCtx, periodId: string, action: PayrollAction) {
  const period = await db.payrollPeriod.findFirst({ where: { id: periodId }, include: { employer: true } });
  if (!period) throw new PayrollNotFoundError("Période introuvable.");
  assertCan(ctx.access, period.employer.structure, action);
  return period;
}

/** « 2026-12-31 » → Date UTC ; chaîne vide ou absente → null. */
export function dateOrNull(v: string | null | undefined): Date | null {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new PayrollRuleError(`Date invalide : ${v}`);
  return new Date(`${v}T00:00:00.000Z`);
}

export function emptyToNull<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v;
  return out as T;
}
